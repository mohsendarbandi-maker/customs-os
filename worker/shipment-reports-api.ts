import { buildShipmentReportDigest, formatShipmentReportDigest } from './shipment-report-automation';
import type { ShipmentReportAutomationDatabase, ShipmentReportType } from './shipment-report-automation';
import {
  buildShipmentReportData,
  formatShipmentReport,
  listShipmentReportShipments,
  type ShipmentReportCategory,
  type ShipmentReportDatabase,
  type ShipmentReportOptions,
  type ShipmentReportPhase,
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
const PHASES = new Set<ShipmentReportPhase>(['pre','customs','exit','finance']);
const parseJsonRecord = (value: string | null): Record<string, unknown> => {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
};
const booleanRecord = (value: Record<string, unknown>): Record<string, boolean> =>
  Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
const stringList = (value: string | null, valid?: Set<string>): string[] => {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((item): item is string =>
      typeof item === 'string' && (!valid || valid.has(item)));
  } catch {
    // Comma-separated fallback is retained for existing report links.
  }
  return value.split(',').filter(item => !valid || valid.has(item));
};
const parseOptions = (url: URL): ShipmentReportOptions => {
  const fields = booleanRecord(parseJsonRecord(url.searchParams.get('fields')));
  const companyFields = booleanRecord(parseJsonRecord(url.searchParams.get('companyFields')));
  const items = booleanRecord(parseJsonRecord(url.searchParams.get('items')));
  const statuses = stringList(url.searchParams.get('statuses'), STATUSES) as ShipmentReportCategory[];
  const phases = stringList(url.searchParams.get('phases'), PHASES) as ShipmentReportPhase[];
  const order = stringList(url.searchParams.get('order')).slice(0, 250);
  if (url.searchParams.get('date') === '0') fields.date = false;
  if (url.searchParams.get('cottage') === '0') fields.cottage = false;
  if (url.searchParams.get('route') === '0') fields.path = false;
  if (url.searchParams.get('amounts') === '0') fields.amounts = false;
  if (url.searchParams.get('amounts') === '1') fields.amounts = true;
  if (url.searchParams.get('notes') === '1') fields.notes = true;
  return {
    statuses: statuses.length ? statuses : undefined,
    statusFilter: (['all','done','progress','pending','blocker'].includes(url.searchParams.get('statusFilter') || 'all')
      ? url.searchParams.get('statusFilter') : 'all') as ShipmentReportOptions['statusFilter'],
    phases: phases.length ? phases : undefined,
    fields: Object.keys(fields).length ? fields : undefined,
    companyFields: Object.keys(companyFields).length ? companyFields : undefined,
    items: Object.keys(items).length ? items : undefined,
    order: order.length ? order : undefined,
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
  if (url.pathname === PREFIX + '/digest') {
    const reportType = url.searchParams.get('type') as ShipmentReportType | null;
    const allowed = new Set(['one_shipment','company_active','company_today','today_activity','all_active','company_overview','milestone_board']);
    if (!reportType || !allowed.has(reportType)) return fail('INVALID_REPORT_TYPE', 422);
    const options = parseOptions(url);
    const digest = await buildShipmentReportDigest(db as unknown as ShipmentReportAutomationDatabase, profile.organization_id, reportType, {
      clientId: url.searchParams.get('clientId'),
      shipmentId: url.searchParams.get('shipmentId'),
      options: {
        includeChecklist: url.searchParams.get('includeChecklist') !== '0',
        phases: options.phases,
        statuses: options.statuses,
        statusFilter: options.statusFilter,
        fields: options.fields,
        companyFields: options.companyFields,
        items: options.items,
        order: options.order,
      },
    });
    return json({ ok: true, digest, report: formatShipmentReportDigest(digest) });
  }
  const shipmentId = (() => {
    if (url.pathname === PREFIX || url.pathname === PREFIX + '/') return null;
    if (!url.pathname.startsWith(PREFIX + '/')) return fail('NOT_FOUND',404);
    const raw = url.pathname.slice(PREFIX.length + 1);
    if (!raw || raw.includes('/')) return fail('INVALID_SHIPMENT_ID',400);
    try {
      const id = decodeURIComponent(raw);
      return id && id.length <= 128 && !id.includes('/') ? id : fail('INVALID_SHIPMENT_ID',400);
    } catch {
      return fail('INVALID_SHIPMENT_ID',400);
    }
  })();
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
