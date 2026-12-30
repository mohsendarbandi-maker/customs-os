import { buildShipmentReportDigest, formatShipmentReportDigest } from './shipment-report-automation';
import type { ShipmentReportAutomationDatabase, ShipmentReportType } from './shipment-report-automation';
import {
  buildShipmentReportData,
  formatShipmentReport,
  listShipmentReportShipments,
  type ShipmentReportCategory,
  type ShipmentReportDatabase,
  type ShipmentReportOptions,
} from './shipment-report-core';

export interface ShipmentReportsProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

const PREFIX = '/api/shipment-reports';
const READ_ROLES = new Set(['owner','admin','broker','accountant','warehouse']);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});
const fail = (code: string, status: number) => json({ ok: false, error: code }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const STATUSES = new Set<ShipmentReportCategory>(['done','progress','pending','blocker']);
const parseShipmentId = (pathname: string): string | null | Response => {
  if (pathname === PREFIX || pathname === PREFIX + '/') return null;
  if (!pathname.startsWith(PREFIX + '/')) return fail('NOT_FOUND',404);
  const raw = pathname.slice(PREFIX.length + 1);
  if (!raw || raw.includes('/')) return fail('INVALID_SHIPMENT_ID',400);
  try {
    const id = decodeURIComponent(raw);
    return id && id.length <= 128 && !id.includes('/') ? id : fail('INVALID_SHIPMENT_ID',400);
  } catch {
    return fail('INVALID_SHIPMENT_ID',400);
  }
};
const parseOptions = (url: URL): ShipmentReportOptions => {
  const rawStatuses = url.searchParams.get('statuses');
  const statuses = rawStatuses === null
    ? undefined
    : rawStatuses.split(',').filter((value): value is ShipmentReportCategory => STATUSES.has(value as ShipmentReportCategory));
  return {
    statuses,
    showDate: url.searchParams.get('date') !== '0',
    showCottage: url.searchParams.get('cottage') !== '0',
    showRoute: url.searchParams.get('route') !== '0',
    showAmounts: url.searchParams.get('amounts') !== '0',
    showNotes: url.searchParams.get('notes') === '1',
  };
};

export const handleShipmentReportsApi = async (
  request: Request,
  db: ShipmentReportDatabase,
  url: URL,
  profile: ShipmentReportsProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.id || !profile.organization_id || !READ_ROLES.has(profile.role)) {
    return fail('FORBIDDEN',403);
  }
  if (request.method === 'OPTIONS') return new Response(null,{status:204});
  if (request.method !== 'GET') return fail('METHOD_NOT_ALLOWED',405);
  if (!sameOrigin(request,url)) return fail('ORIGIN_FORBIDDEN',403);
  if (url.pathname === PREFIX + '/digest' && request.method === 'GET') {
    const reportType = url.searchParams.get('type') as ShipmentReportType | null;
    const allowed = new Set(['one_shipment','company_active','company_today','today_activity','all_active','company_overview','milestone_board']);
    if (!reportType || !allowed.has(reportType)) return fail('INVALID_REPORT_TYPE', 422);
    const phases = (url.searchParams.get('phases') || 'declaration,customs,exit,finance')
      .split(',').filter(value => ['declaration','customs','exit','finance'].includes(value));
    const digest = await buildShipmentReportDigest(db as unknown as ShipmentReportAutomationDatabase, profile.organization_id, reportType, {
      clientId: url.searchParams.get('clientId'),
      shipmentId: url.searchParams.get('shipmentId'),
      options: { includeChecklist: url.searchParams.get('includeChecklist') === '1', phases },
    });
    return json({ ok: true, digest, report: formatShipmentReportDigest(digest) });
  }
  const shipmentId = parseShipmentId(url.pathname);
  if (shipmentId instanceof Response) return shipmentId;
  try {
    if (!shipmentId) {
      const shipments = await listShipmentReportShipments(db,profile.organization_id);
      return json({ok:true,shipments});
    }
    const data = await buildShipmentReportData(db,profile.organization_id,shipmentId);
    if (!data) return fail('SHIPMENT_NOT_FOUND',404);
    const options = parseOptions(url);
    return json({
      ok:true,
      data,
      report:formatShipmentReport(data,options),
    });
  } catch (error) {
    console.error('[Shipment reports D1 API] read failed:',error instanceof Error?error.message:String(error));
    return fail('SHIPMENT_REPORTS_NOT_READY',503);
  }
};
