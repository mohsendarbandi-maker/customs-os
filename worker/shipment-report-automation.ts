import {
  buildShipmentReportData,
  type ShipmentReportCategory,
  type ShipmentReportData,
  type ShipmentReportDatabase,
} from './shipment-report-core';
import { resolveMessengerSecret, type MessengerPlatform, type MessengerWorkerEnv } from './messenger-worker-secrets';

export type ShipmentReportType =
  | 'one_shipment'
  | 'company_active'
  | 'company_today'
  | 'today_activity'
  | 'all_active'
  | 'company_overview'
  | 'milestone_board';

export interface ShipmentReportAutomationStatement {
  bind(...values: unknown[]): ShipmentReportAutomationStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface ShipmentReportAutomationDatabase extends ShipmentReportDatabase {
  prepare(sql: string): ShipmentReportAutomationStatement;
}
export interface ShipmentReportAutomationProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}
type Row = Record<string, unknown>;
type ReportPhase = 'pre' | 'customs' | 'exit' | 'finance';
type ReportOptions = {
  includeChecklist?: boolean;
  separateCompanies?: boolean;
  phases?: ReportPhase[];
  statuses?: ShipmentReportCategory[];
  statusFilter?: 'all' | ShipmentReportCategory;
  fields?: Record<string, boolean>;
  companyFields?: Record<string, boolean>;
  items?: Record<string, boolean>;
  order?: string[];
};
type ShipmentRow = {
  id: string;
  client_id: string | null;
  client_name: string | null;
  display_name: string | null;
  bill_of_lading_no: string | null;
  current_status: string | null;
  last_activity_at: string | null;
};
type ReportCompany = {
  id: string | null;
  name: string;
  shipments: Array<ShipmentReportData & { lastActivityAt: string | null }>;
};
export interface ShipmentReportDigest {
  reportType: ShipmentReportType;
  title: string;
  reportDate: string;
  reportDateKey: string;
  scopeLabel: string;
  totals: {
    companies: number;
    shipments: number;
    declared: number;
    permitIssued: number;
    shipPassed: number;
    financeClosed: number;
  };
  companies: ReportCompany[];
  options: Required<ReportOptions>;
}
type ScheduleRow = {
  id: string;
  organization_id: string;
  connection_id: string;
  messenger_chat_id: string;
  external_chat_id: string;
  platform: MessengerPlatform;
  title: string;
  report_type: ShipmentReportType;
  client_id: string | null;
  shipment_id: string | null;
  send_time: string;
  options_json: string;
  attempt_count?: number;
};

const REPORT_TYPES = new Set<ShipmentReportType>([
  'one_shipment', 'company_active', 'company_today', 'today_activity',
  'all_active', 'company_overview', 'milestone_board',
]);
const PHASES = new Set<ReportPhase>(['pre', 'customs', 'exit', 'finance']);
const STATUSES = new Set<ShipmentReportCategory>(['done', 'progress', 'pending', 'blocker']);
const PHASE_LABELS: Record<ReportPhase, string> = {
  pre: 'قبل از اظهار',
  customs: 'تشریفات گمرکی',
  exit: 'درب خروج',
  finance: 'تسویه مالی',
};
const STATUS_LABELS: Record<ShipmentReportCategory, string> = {
  done: 'انجام شده',
  progress: 'در حال انجام',
  pending: 'در انتظار اقدام',
  blocker: 'موانع / نیازمند پیگیری',
};
const TYPE_LABELS: Record<ShipmentReportType, string> = {
  one_shipment: 'گزارش یک محموله',
  company_active: 'محموله‌های فعال یک شرکت',
  company_today: 'فعالیت امروز یک شرکت',
  today_activity: 'فعالیت امروز همه شرکت‌ها',
  all_active: 'همه محموله‌های فعال به تفکیک شرکت',
  company_overview: 'فهرست شرکت‌ها و وضعیت محموله‌ها',
  milestone_board: 'گزارش مرحله‌ای اظهار، پروانه، خروج و تسویه',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff' },
});
const fail = (error: string, status = 400) => json({ ok: false, error }, status);
const text = (value: unknown): string => value == null ? '' : String(value).trim();
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const tehranParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
};
const tehranReportWindow = (now = new Date()) => {
  const parts = tehranParts(now);
  const key = String(parts.year).padStart(4, '0') + '-' +
    String(parts.month).padStart(2, '0') + '-' + String(parts.day).padStart(2, '0');
  // Iran is UTC+03:30. This computes Tehran midnight as an absolute UTC instant.
  const startMs = Date.UTC(parts.year, parts.month - 1, parts.day) - (210 * 60 * 1000);
  return {
    key,
    start: new Date(startMs).toISOString(),
    end: new Date(startMs + 24 * 60 * 60 * 1000).toISOString(),
    label: new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(now),
    time: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(now),
  };
};
const DEFAULT_REPORT_FIELDS: Record<string, boolean> = {
  company: true, date: true, document: true, bl: true, cottage: true,
  path: true, inspector: true, identifier: true, registrationOrder: true,
  warehouseReceipt: true, vessel: true, cargo: true, status: true,
  nextAction: true, amounts: false, notes: false,
  completed: true, inProgress: true, pending: true, blockers: true,
};
const DEFAULT_COMPANY_FIELDS: Record<string, boolean> = {
  company: true, date: true, document: true, bl: true, cottage: true, summary: true,
};
const parseOptions = (value: unknown): Required<ReportOptions> => {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
  const phases = Array.isArray(raw.phases)
    ? raw.phases.filter((phase): phase is ReportPhase => typeof phase === 'string' && PHASES.has(phase as ReportPhase))
    : ['pre', 'customs', 'exit', 'finance'] as ReportPhase[];
  const statuses = Array.isArray(raw.statuses)
    ? raw.statuses.filter((status): status is ShipmentReportCategory => typeof status === 'string' && STATUSES.has(status as ShipmentReportCategory))
    : [];
  const rawFields = raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields) ? raw.fields as Row : {};
  const rawCompanyFields = raw.companyFields && typeof raw.companyFields === 'object' && !Array.isArray(raw.companyFields)
    ? raw.companyFields as Row : {};
  const rawItems = raw.items && typeof raw.items === 'object' && !Array.isArray(raw.items) ? raw.items as Row : {};
  const fields = { ...DEFAULT_REPORT_FIELDS };
  for (const [key, value] of Object.entries(rawFields)) if (typeof value === 'boolean') fields[key] = value;
  const companyFields = { ...DEFAULT_COMPANY_FIELDS };
  for (const [key, value] of Object.entries(rawCompanyFields)) if (typeof value === 'boolean') companyFields[key] = value;
  const items: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(rawItems)) if (typeof value === 'boolean') items[key] = value;
  const statusFilter = typeof raw.statusFilter === 'string' && ['all', ...STATUSES].includes(raw.statusFilter)
    ? raw.statusFilter as 'all' | ShipmentReportCategory : 'all';
  const order = Array.isArray(raw.order)
    ? raw.order.filter((key): key is string => typeof key === 'string' && key.length <= 160).slice(0, 250)
    : [];
  return {
    includeChecklist: raw.includeChecklist !== false,
    separateCompanies: raw.separateCompanies === true,
    phases,
    statuses,
    statusFilter,
    fields,
    companyFields,
    items,
    order,
  };
};
const isReportType = (value: unknown): value is ShipmentReportType =>
  typeof value === 'string' && REPORT_TYPES.has(value as ShipmentReportType);
const validTime = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{2}:(00|15|30|45)$/.test(value)) return false;
  const [hours, minutes] = value.split(':').map(Number);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
};
const nowIso = () => new Date().toISOString();

const TARGETS_SQL =
  'SELECT s.id,COALESCE(s.client_id,c.client_id) AS client_id,cl.name AS client_name,' +
  's.display_name,s.bill_of_lading_no,s.current_status,' +
  'MAX(COALESCE(s.created_at,\'\'),COALESCE(s.updated_at,\'\'),COALESCE(c.created_at,\'\'),COALESCE(c.updated_at,\'\'),' +
  'COALESCE(d.updated_at,\'\'),' +
  'COALESCE((SELECT MAX(e.created_at) FROM customs_declaration_workflow_events e WHERE e.organization_id=s.organization_id AND e.declaration_id=d.id),\'\'),' +
  'COALESCE((SELECT MAX(w.updated_at) FROM customs_declaration_workflow w WHERE w.organization_id=s.organization_id AND w.declaration_id=d.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM declaration_checklist_items x WHERE x.organization_id=s.organization_id AND x.declaration_id=d.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM declaration_exit_checklist_items x WHERE x.organization_id=s.organization_id AND x.declaration_id=d.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM customs_documents x WHERE x.organization_id=s.organization_id AND x.shipment_id=s.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM shipment_documents x WHERE x.organization_id=s.organization_id AND x.shipment_id=s.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM shipment_customs_data x WHERE x.organization_id=s.organization_id AND x.shipment_id=s.id),\'\'),' +
  'COALESCE((SELECT MAX(x.updated_at) FROM registration_orders x WHERE x.organization_id=s.organization_id AND x.id=s.registration_order_id),\'\'),' +
  'COALESCE((SELECT MAX(x.created_at) FROM shipment_tracking_events x WHERE x.organization_id=s.organization_id AND x.shipment_id=s.id),\'\')) AS last_activity_at ' +
  'FROM shipments s ' +
  'LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
  'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id ' +
  'LEFT JOIN customs_declarations d ON d.id=(SELECT d2.id FROM customs_declarations d2 WHERE d2.shipment_id=s.id AND d2.organization_id=s.organization_id ORDER BY d2.created_at DESC,d2.id DESC LIMIT 1) ' +
  'WHERE s.organization_id=? AND COALESCE(s.current_status,\'\')<>\'cancelled\' ' +
  'ORDER BY last_activity_at DESC,s.updated_at DESC,s.id LIMIT 500';

export const buildShipmentReportDigest = async (
  db: ShipmentReportAutomationDatabase,
  organizationId: string,
  reportType: ShipmentReportType,
  filter: { clientId?: string | null; shipmentId?: string | null; options?: unknown } = {},
  now = new Date(),
): Promise<ShipmentReportDigest> => {
  if (!REPORT_TYPES.has(reportType)) throw new Error('INVALID_REPORT_TYPE');
  if (['company_active', 'company_today'].includes(reportType) && !filter.clientId) throw new Error('COMPANY_REQUIRED');
  if (reportType === 'one_shipment' && !filter.shipmentId) throw new Error('SHIPMENT_REQUIRED');
  const window = tehranReportWindow(now);
  const options = parseOptions(filter.options);
  const result = await db.prepare(TARGETS_SQL).bind(organizationId).all<ShipmentRow>();
  let rows = result.results.filter(row => text(row.current_status).toLowerCase() !== 'cancelled');
  if (['company_active', 'all_active'].includes(reportType)) {
    rows = rows.filter(row => text(row.current_status).toLowerCase() !== 'completed');
  }
  if (reportType === 'one_shipment') rows = rows.filter(row => row.id === filter.shipmentId);
  if (['company_active', 'company_today'].includes(reportType)) rows = rows.filter(row => row.client_id === filter.clientId);
  if (['today_activity', 'company_today'].includes(reportType)) {
    rows = rows.filter(row => !!row.last_activity_at && row.last_activity_at >= window.start && row.last_activity_at < window.end);
  }
  if (reportType === 'company_overview' || reportType === 'milestone_board' || reportType === 'all_active') {
    // All non-cancelled operational shipments are grouped by their cargo owner.
  }
  rows = rows.slice(0, reportType === 'one_shipment' ? 1 : 100);

  const companies = new Map<string, ReportCompany>();
  for (const row of rows) {
    const data = await buildShipmentReportData(db, organizationId, row.id);
    if (!data) continue;
    const id = row.client_id || null;
    const key = id || '__unassigned__';
    let group = companies.get(key);
    if (!group) {
      group = { id, name: row.client_name || 'صاحب کالا ثبت نشده', shipments: [] };
      companies.set(key, group);
    }
    group.shipments.push({ ...data, lastActivityAt: row.last_activity_at || null });
  }
  const groups = [...companies.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  const allShipments = groups.flatMap(company => company.shipments);
  const title = TYPE_LABELS[reportType];
  const scopeLabel = reportType === 'one_shipment'
    ? 'یک محموله'
    : ['company_active', 'company_today'].includes(reportType)
      ? groups[0]?.name || 'شرکت انتخاب‌شده'
      : reportType === 'today_activity' ? 'فعالیت‌های ثبت‌شده امروز در همه شرکت‌ها'
        : 'همه شرکت‌ها و محموله‌های غیرلغوشده';
  return {
    reportType,
    title,
    reportDate: window.label,
    reportDateKey: window.key,
    scopeLabel,
    totals: {
      companies: groups.length,
      shipments: allShipments.length,
      declared: allShipments.filter(item => item.milestones.declared).length,
      permitIssued: allShipments.filter(item => item.milestones.permitIssued).length,
      shipPassed: allShipments.filter(item => item.shipment.shipPassed).length,
      financeClosed: allShipments.filter(item => item.shipment.financeStatus === 'closed').length,
    },
    companies: groups,
    options,
  };
};

export const formatShipmentReportDigest = (digest: ShipmentReportDigest): string => {
  const options = digest.options;
  const fields = options.fields;
  const companyFields = options.companyFields;
  const selectedPhases = new Set(options.phases);
  const selectedStatuses = options.statuses.length
    ? new Set(options.statuses)
    : options.statusFilter !== 'all' ? new Set([options.statusFilter]) : null;
  const categoryField: Record<ShipmentReportCategory, string> = {
    done: 'completed', progress: 'inProgress', pending: 'pending', blocker: 'blockers',
  };
  const categoryEnabled = (category: ShipmentReportCategory) =>
    (!selectedStatuses || selectedStatuses.has(category)) && fields[categoryField[category]] !== false;
  const lines = [
    '📊 ' + digest.title,
    ...(companyFields.date && fields.date ? ['📅 تاریخ گزارش: ' + digest.reportDate] : []),
    '📌 ' + digest.scopeLabel,
    ...(companyFields.summary ? [
      '🏢 تعداد شرکت‌ها: ' + digest.totals.companies.toLocaleString('fa-IR'),
      '🚢 تعداد محموله‌ها: ' + digest.totals.shipments.toLocaleString('fa-IR'),
    ] : []),
  ];
  const milestoneTotals = [
    ...(categoryEnabled('done') ? [
      ...(selectedPhases.has('customs') ? ['اظهار شده: ' + digest.totals.declared.toLocaleString('fa-IR'), 'پروانه شده: ' + digest.totals.permitIssued.toLocaleString('fa-IR')] : []),
      ...(selectedPhases.has('exit') ? ['درب خروج: ' + digest.totals.shipPassed.toLocaleString('fa-IR')] : []),
      ...(selectedPhases.has('finance') ? ['تسویه مالی: ' + digest.totals.financeClosed.toLocaleString('fa-IR')] : []),
    ] : []),
  ];
  if (milestoneTotals.length && companyFields.summary) lines.push(milestoneTotals.join(' · '));
  for (const company of digest.companies) {
    if (companyFields.company && fields.company) {
      lines.push('', '🏢 ' + company.name + ' — ' + company.shipments.length.toLocaleString('fa-IR') + ' محموله');
    }
    for (const report of company.shipments) {
      const shipment = report.shipment;
      if (companyFields.document && fields.document) lines.push('🚢 ' + shipment.displayName);
      const meta: string[] = [];
      if (companyFields.bl && fields.bl && shipment.billOfLadingNo) meta.push('بارنامه: ' + shipment.billOfLadingNo);
      if (companyFields.cottage && fields.cottage && shipment.kottajNumber) meta.push('کوتاژ: ' + shipment.kottajNumber);
      if (fields.path && shipment.customsPath) meta.push('مسیر: ' + shipment.customsPath);
      if (fields.path && shipment.customsOfficeName) meta.push('گمرک: ' + shipment.customsOfficeName);
      if (fields.inspector && shipment.inspectorNumber) meta.push('ارزیاب: ' + shipment.inspectorNumber);
      if (fields.identifier && shipment.caseNumber) meta.push('شناسه پرونده: ' + shipment.caseNumber);
      if (fields.registrationOrder && shipment.registrationOrderNo) meta.push('ثبت سفارش: ' + shipment.registrationOrderNo +
        (shipment.registrationOrderDate ? ' · ' + shipment.registrationOrderDate : ''));
      if (fields.warehouseReceipt && shipment.warehouseReceiptNo) meta.push('قبض انبار: ' + shipment.warehouseReceiptNo +
        (shipment.warehouseReceiptDate ? ' · ' + shipment.warehouseReceiptDate : ''));
      if (fields.vessel && shipment.vesselType) meta.push('کشتی: ' + shipment.vesselType);
      if (fields.cargo && shipment.cargoDescription) meta.push('شرح کالا: ' + shipment.cargoDescription);
      if (fields.amounts && shipment.invoiceAmount != null) meta.push('ارزش فاکتور: ' + Number(shipment.invoiceAmount).toLocaleString('fa-IR') + (shipment.invoiceCurrency ? ' ' + shipment.invoiceCurrency : ''));
      if (fields.amounts && shipment.customsValueIrr != null) meta.push('ارزش گمرکی: ' + Number(shipment.customsValueIrr).toLocaleString('fa-IR') + ' ریال');
      if (fields.amounts && shipment.importDutyRate != null) meta.push('نرخ حقوق ورودی: ' + Number(shipment.importDutyRate).toLocaleString('fa-IR') + '٪');
      if (fields.amounts && shipment.importDutyIrr != null) meta.push('حقوق ورودی: ' + Number(shipment.importDutyIrr).toLocaleString('fa-IR') + ' ریال');
      if (fields.amounts && shipment.vatIrr != null) meta.push('مالیات بر ارزش افزوده: ' + Number(shipment.vatIrr).toLocaleString('fa-IR') + ' ریال');
      if (fields.amounts && shipment.totalPayableIrr != null) meta.push('جمع قابل پرداخت: ' + Number(shipment.totalPayableIrr).toLocaleString('fa-IR') + ' ریال');
      if (fields.amounts && shipment.totalDutiesIrr != null) meta.push('حقوق و عوارض اظهارشده: ' + Number(shipment.totalDutiesIrr).toLocaleString('fa-IR') + ' ریال');
      if (fields.amounts && shipment.finalSettlementAmountIrr != null) meta.push('مبلغ تسویه نهایی: ' + Number(shipment.finalSettlementAmountIrr).toLocaleString('fa-IR') + ' ریال');
      if (meta.length) lines.push('  ' + meta.join(' · '));
      const milestones = [
        ...(selectedPhases.has('customs') && categoryEnabled(report.milestones.declared ? 'done' : 'pending')
          ? [report.milestones.declared ? 'اظهار شد' : 'در انتظار اظهار'] : []),
        ...(selectedPhases.has('customs') && categoryEnabled(report.milestones.permitIssued ? 'done' : 'pending')
          ? [report.milestones.permitIssued ? 'پروانه شد' : 'پروانه نشده'] : []),
        ...(selectedPhases.has('exit') && categoryEnabled(shipment.shipPassed ? 'done' : 'pending')
          ? [shipment.shipPassed ? 'درب خروج انجام شد' : 'درب خروج ثبت نشده'] : []),
        ...(selectedPhases.has('finance') && categoryEnabled(shipment.financeStatus === 'closed' ? 'done' : shipment.financeStatus === 'ready' ? 'progress' : 'pending')
          ? [shipment.financeStatus === 'closed' ? 'تسویه مالی شد' : shipment.financeStatus === 'ready' ? 'در حال تسویه مالی' : 'تسویه مالی باقی است'] : []),
      ];
      if (fields.status && milestones.length) lines.push('  وضعیت مراحل: ' + milestones.join(' | '));
      if (fields.nextAction && shipment.nextAction) lines.push('  اقدام بعدی: ' + shipment.nextAction);
      if (['today_activity', 'company_today'].includes(digest.reportType) && report.lastActivityAt) {
        lines.push('  آخرین فعالیت: ' + report.lastActivityAt);
      }
      if (!options.includeChecklist) continue;
      for (const phase of options.phases) {
        const phaseItems = report.items.filter(entry => entry.phase === phase &&
          options.items[entry.key] !== false &&
          (!selectedStatuses || selectedStatuses.has(entry.category)) &&
          fields[categoryField[entry.category]]);
        if (!phaseItems.length) continue;
        const requestedOrder = options.order;
        phaseItems.sort((a, b) => {
          const ai = requestedOrder.indexOf(a.key), bi = requestedOrder.indexOf(b.key);
          if (ai < 0 && bi < 0) return 0;
          if (ai < 0) return 1;
          if (bi < 0) return -1;
          return ai - bi;
        });
        lines.push('  【' + PHASE_LABELS[phase] + '】');
        const groups = [...new Set(phaseItems.map(entry => entry.group || 'موارد'))];
        for (const groupName of groups) {
          const groupItems = phaseItems.filter(entry => (entry.group || 'موارد') === groupName);
          if (groups.length > 1 && groupName !== 'موارد') lines.push('    ' + groupName + ':');
          for (const category of ['done', 'progress', 'pending', 'blocker'] as ShipmentReportCategory[]) {
            if (!fields[categoryField[category]] || (selectedStatuses && !selectedStatuses.has(category))) continue;
            const selected = groupItems.filter(entry => entry.category === category);
            if (!selected.length) continue;
            lines.push('      ' + STATUS_LABELS[category] + ':');
            for (const item of selected) {
              lines.push('        - ' + item.title + (item.detail ? ': ' + item.detail : ''));
              if (fields.notes && item.note) lines.push('          توضیحات: ' + item.note);
            }
          }
        }
      }
    }
  }
  if (!digest.companies.length) lines.push('', 'موردی برای نمایش در این گزارش پیدا نشد.');
  return lines.join('\n');
};
const splitMessage = (value: string, max = 3800): string[] => {
  const chunks: string[] = [];
  let current = '';
  for (const line of value.split('\n')) {
    if (line.length > max) {
      if (current) { chunks.push(current); current = ''; }
      for (let offset = 0; offset < line.length; offset += max) chunks.push(line.slice(offset, offset + max));
      continue;
    }
    if (current && current.length + line.length + 1 > max) {
      chunks.push(current);
      current = line;
    } else current += (current ? '\n' : '') + line;
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : ['گزارش محموله'];
};
const providerSend = async (
  platform: MessengerPlatform,
  token: string,
  chatId: string,
  message: string,
): Promise<string> => {
  const base = platform === 'telegram' ? 'https://api.telegram.org/bot' : 'https://tapi.bale.ai/bot';
  const response = await fetch(base + token + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: message, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !result || result.ok === false || result.error) {
    const description = typeof result?.description === 'string' ? result.description : '';
    const reason = description.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 72);
    throw new Error(platform.toUpperCase() + '_SEND_FAILED_' + response.status + (reason ? '_' + reason : ''));
  }
  const payload = result.result && typeof result.result === 'object' ? result.result as Row : {};
  return text(payload.message_id);
};
const sendDigest = async (
  db: ShipmentReportAutomationDatabase,
  env: MessengerWorkerEnv,
  destination: { id: string; organization_id: string; connection_id: string; external_chat_id: string; platform: MessengerPlatform },
  digest: ShipmentReportDigest,
): Promise<string[]> => {
  const token = resolveMessengerSecret(env, destination.platform, 'access');
  if (!token) throw new Error('MESSENGER_ACCESS_SECRET_MISSING');
  const reports = digest.options.separateCompanies && digest.companies.length > 1
    ? digest.companies.map(company => {
      const companyShipments = company.shipments;
      return {
        ...digest,
        title: digest.title + ' — ' + company.name,
        scopeLabel: company.name,
        totals: {
          companies: 1,
          shipments: companyShipments.length,
          declared: companyShipments.filter(item => item.milestones.declared).length,
          permitIssued: companyShipments.filter(item => item.milestones.permitIssued).length,
          shipPassed: companyShipments.filter(item => item.shipment.shipPassed).length,
          financeClosed: companyShipments.filter(item => item.shipment.financeStatus === 'closed').length,
        },
        companies: [company],
      };
    })
    : [digest];
  const messages = reports.flatMap(report => splitMessage(formatShipmentReportDigest(report)));
  // Leave headroom under the Workers Free external-subrequest limit of 50.
  if (messages.length > 40) throw new Error('REPORT_TOO_LARGE_FOR_FREE_SEND_LIMIT');
  const ids: string[] = [];
  for (const chunk of messages) {
    const messageId = await providerSend(destination.platform, token, destination.external_chat_id, chunk);
    ids.push(messageId);
    if (messageId) {
      const now = nowIso();
      try {
        await db.prepare(
          'INSERT OR IGNORE INTO messenger_worker_messages ' +
          '(id,organization_id,connection_id,external_chat_id,direction,message_type,external_message_id,sender_name,text_body,status,payload_summary,created_at,sent_at) ' +
          "VALUES (?,?,?,?,'outbound','text',?,'Customs OS',?,'sent',?,?,?)",
        ).bind(
          crypto.randomUUID(), destination.organization_id, destination.connection_id,
          destination.external_chat_id, messageId, chunk,
          JSON.stringify({ source: 'shipment_report_automation', reportType: digest.reportType, reportDate: digest.reportDateKey }),
          now, now,
        ).run();
      } catch {
        // The provider delivery has already succeeded. Message-history logging is best effort.
      }
    }
  }
  return ids;
};

export const handleShipmentReportAutomationApi = async (
  request: Request,
  db: ShipmentReportAutomationDatabase,
  url: URL,
  profile: ShipmentReportAutomationProfile,
  env: MessengerWorkerEnv,
): Promise<Response | null> => {
  if (url.pathname !== '/api/messenger/shipment-report-automation') return null;
  if (!profile.is_active || !['owner', 'admin'].includes(profile.role)) return fail('FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  try {
    if (request.method === 'GET') {
      const [destinations, clients, schedules] = await Promise.all([
        db.prepare(
          "SELECT ch.id,ch.display_name,ch.external_chat_id,ch.connection_id,conn.platform,conn.display_name AS connection_name " +
          "FROM messenger_worker_chats ch JOIN messenger_worker_connections conn ON conn.id=ch.connection_id AND conn.organization_id=ch.organization_id " +
          "WHERE ch.organization_id=? AND ch.purpose='daily_report' AND ch.enabled=1 AND conn.enabled=1 ORDER BY conn.display_name,ch.display_name",
        ).bind(profile.organization_id).all<Row>(),
        db.prepare(
          'SELECT cl.id,cl.name,COUNT(s.id) AS shipment_count FROM clients cl ' +
          'LEFT JOIN shipments s ON s.organization_id=cl.organization_id AND COALESCE(s.current_status,\'\')<>\'cancelled\' ' +
          'LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
          'WHERE cl.organization_id=? AND COALESCE(s.client_id,c.client_id,cl.id)=cl.id GROUP BY cl.id,cl.name ORDER BY cl.name',
        ).bind(profile.organization_id).all<Row>(),
        db.prepare(
          'SELECT sc.id,sc.messenger_chat_id,sc.title,sc.report_type,sc.client_id,sc.shipment_id,sc.send_time,sc.options_json,sc.enabled,' +
          'ch.display_name AS destination_name,ch.external_chat_id,conn.platform,cl.name AS client_name,' +
          's.display_name AS shipment_name,s.bill_of_lading_no ' +
          'FROM messenger_worker_shipment_report_schedules sc ' +
          'JOIN messenger_worker_chats ch ON ch.id=sc.messenger_chat_id AND ch.organization_id=sc.organization_id ' +
          'JOIN messenger_worker_connections conn ON conn.id=sc.connection_id AND conn.organization_id=sc.organization_id ' +
          'LEFT JOIN clients cl ON cl.id=sc.client_id AND cl.organization_id=sc.organization_id ' +
          'LEFT JOIN shipments s ON s.id=sc.shipment_id AND s.organization_id=sc.organization_id ' +
          'WHERE sc.organization_id=? ORDER BY sc.send_time,sc.created_at',
        ).bind(profile.organization_id).all<Row>(),
      ]);
      const availableDestinations = destinations.results.filter(item => {
        const platform = text(item.platform);
        return (platform === 'telegram' || platform === 'bale') &&
          Boolean(resolveMessengerSecret(env, platform, 'access'));
      });
      return json({ ok: true, destinations: availableDestinations, companies: clients.results, schedules: schedules.results, reportTypes: [...REPORT_TYPES].map(value => ({ value, label: TYPE_LABELS[value] })) });
    }
    if (request.method === 'POST') {
      const body = await request.json() as Row;
      const action = text(body.action);
      if (action === 'send') {
        const destinationId = text(body.destinationId);
        const destination = await db.prepare(
          "SELECT ch.id,ch.organization_id,ch.connection_id,ch.external_chat_id,conn.platform " +
          "FROM messenger_worker_chats ch JOIN messenger_worker_connections conn ON conn.id=ch.connection_id AND conn.organization_id=ch.organization_id " +
          "WHERE ch.id=? AND ch.organization_id=? AND ch.purpose='daily_report' AND ch.enabled=1 AND conn.enabled=1 LIMIT 1",
        ).bind(destinationId, profile.organization_id).first<{ id: string; organization_id: string; connection_id: string; external_chat_id: string; platform: MessengerPlatform }>();
        if (!destination) return fail('REPORT_DESTINATION_NOT_FOUND', 404);
        if (!resolveMessengerSecret(env, destination.platform, 'access')) return fail('MESSENGER_ACCESS_SECRET_MISSING', 503);
        if (!isReportType(body.reportType)) return fail('INVALID_REPORT_TYPE', 422);
        const digest = await buildShipmentReportDigest(db, profile.organization_id, body.reportType, {
          clientId: text(body.clientId) || null,
          shipmentId: text(body.shipmentId) || null,
          options: body.options,
        });
        if (!digest.totals.shipments) return fail('NO_REPORT_ROWS', 422);
        const messageIds = await sendDigest(db, env, destination, digest);
        return json({ ok: true, sent: messageIds.length, reportDate: digest.reportDate, reportTitle: digest.title });
      }
      if (action === 'create' || action === 'update') {
        const reportType = body.reportType;
        const destinationId = text(body.destinationId);
        const sendTime = body.sendTime;
        const title = text(body.title) || (isReportType(reportType) ? TYPE_LABELS[reportType] : 'گزارش زمان‌بندی‌شده');
        if (!isReportType(reportType) || !validTime(sendTime)) return fail('INVALID_SCHEDULE', 422);
        const destination = await db.prepare(
          "SELECT ch.id,ch.connection_id,conn.platform FROM messenger_worker_chats ch JOIN messenger_worker_connections conn " +
          "ON conn.id=ch.connection_id AND conn.organization_id=ch.organization_id " +
          "WHERE ch.id=? AND ch.organization_id=? AND ch.purpose='daily_report' AND ch.enabled=1 AND conn.enabled=1 LIMIT 1",
        ).bind(destinationId, profile.organization_id).first<{ id: string; connection_id: string; platform: MessengerPlatform }>();
        if (!destination) return fail('REPORT_DESTINATION_NOT_FOUND', 404);
        if (!resolveMessengerSecret(env, destination.platform, 'access')) return fail('MESSENGER_ACCESS_SECRET_MISSING', 503);
        const clientId = text(body.clientId) || null;
        const shipmentId = text(body.shipmentId) || null;
        if (['company_active', 'company_today'].includes(reportType as string)) {
          const client = clientId
            ? await db.prepare('SELECT id FROM clients WHERE id=? AND organization_id=? LIMIT 1').bind(clientId, profile.organization_id).first<{ id: string }>()
            : null;
          if (!client) return fail('COMPANY_NOT_FOUND', 404);
        }
        if (reportType === 'one_shipment') {
          const shipment = shipmentId
            ? await db.prepare('SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(shipmentId, profile.organization_id).first<{ id: string }>()
            : null;
          if (!shipment) return fail('SHIPMENT_NOT_FOUND', 404);
        }
        const options = parseOptions(body.options);
        const now = nowIso();
        if (action === 'create') {
          const id = crypto.randomUUID();
          await db.prepare(
            'INSERT INTO messenger_worker_shipment_report_schedules ' +
            '(id,organization_id,connection_id,messenger_chat_id,title,report_type,client_id,shipment_id,send_time,timezone,options_json,enabled,created_by,created_at,updated_at) ' +
            "VALUES (?,?,?,?,?,?,?,?,?,'Asia/Tehran',?,1,?,?,?)",
          ).bind(id, profile.organization_id, destination.connection_id, destination.id, title, reportType, clientId, shipmentId, sendTime, JSON.stringify(options), profile.id, now, now).run();
          return json({ ok: true, scheduleId: id }, 201);
        }
        const scheduleId = text(body.scheduleId);
        if (!scheduleId) return fail('SCHEDULE_ID_REQUIRED', 422);
        const result = await db.prepare(
          'UPDATE messenger_worker_shipment_report_schedules SET connection_id=?,messenger_chat_id=?,title=?,report_type=?,client_id=?,shipment_id=?,send_time=?,options_json=?,updated_at=? ' +
          'WHERE id=? AND organization_id=?',
        ).bind(destination.connection_id, destination.id, title, reportType, clientId, shipmentId, sendTime, JSON.stringify(options), now, scheduleId, profile.organization_id).run();
        return Number(result.meta?.changes || 0) ? json({ ok: true, scheduleId }) : fail('SCHEDULE_NOT_FOUND', 404);
      }
      if (action === 'toggle' || action === 'delete') {
        const scheduleId = text(body.scheduleId);
        if (!scheduleId) return fail('SCHEDULE_ID_REQUIRED', 422);
        const enabled = action === 'toggle' ? (body.enabled === true ? 1 : 0) : 0;
        const result = await db.prepare(
          'UPDATE messenger_worker_shipment_report_schedules SET enabled=?,updated_at=? WHERE id=? AND organization_id=?',
        ).bind(enabled, nowIso(), scheduleId, profile.organization_id).run();
        return Number(result.meta?.changes || 0) ? json({ ok: true, enabled: Boolean(enabled) }) : fail('SCHEDULE_NOT_FOUND', 404);
      }
      return fail('INVALID_ACTION', 422);
    }
    return fail('METHOD_NOT_ALLOWED', 405);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'SHIPMENT_REPORT_AUTOMATION_UNAVAILABLE';
    console.error('[Shipment report automation] request failed:', code);
    if (code === 'REPORT_TOO_LARGE_FOR_FREE_SEND_LIMIT') return fail(code, 422);
    if (code === 'MESSENGER_ACCESS_SECRET_MISSING') return fail(code, 503);
    if (/^(TELEGRAM|BALE)_SEND_FAILED_[0-9]{3}(?:_[A-Z0-9_]+)*$/.test(code)) return fail(code, 502);
    return fail('SHIPMENT_REPORT_AUTOMATION_UNAVAILABLE', 503);
  }
};

export const processShipmentReportSchedules = async (
  db: ShipmentReportAutomationDatabase,
  env: MessengerWorkerEnv,
  now = new Date(),
): Promise<void> => {
  if (env.MESSENGER_PORT_ENABLED !== 'true') return;
  const window = tehranReportWindow(now);
  const nowText = now.toISOString();
  const staleBefore = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const due = await db.prepare(
    'SELECT sc.id,sc.organization_id,sc.connection_id,sc.messenger_chat_id,ch.external_chat_id,conn.platform,' +
    'sc.title,sc.report_type,sc.client_id,sc.shipment_id,sc.send_time,sc.options_json ' +
    'FROM messenger_worker_shipment_report_schedules sc ' +
    'JOIN messenger_worker_chats ch ON ch.id=sc.messenger_chat_id AND ch.organization_id=sc.organization_id ' +
    'JOIN messenger_worker_connections conn ON conn.id=sc.connection_id AND conn.organization_id=sc.organization_id ' +
    "WHERE sc.enabled=1 AND sc.send_time<=? AND ch.enabled=1 AND ch.purpose='daily_report' AND conn.enabled=1 " +
    'AND NOT EXISTS (SELECT 1 FROM messenger_worker_shipment_report_schedule_runs r ' +
    'WHERE r.schedule_id=sc.id AND r.report_date=? AND (' +
    "r.status IN ('sent','skipped') OR (r.status='failed' AND r.attempt_count>=6) OR " +
    "(r.status='sending' AND r.updated_at>=?))) " +
    'ORDER BY sc.send_time,sc.id LIMIT 1',
  ).bind(window.time, window.key, staleBefore).all<ScheduleRow>();
  for (const schedule of due.results) {
    const claim = await db.prepare(
      'INSERT INTO messenger_worker_shipment_report_schedule_runs ' +
      "(id,organization_id,schedule_id,report_date,status,attempt_count,external_message_ids,created_at,updated_at) " +
      "VALUES (?,?,?,?,'sending',1,'[]',?,?) " +
      "ON CONFLICT(schedule_id,report_date) DO UPDATE SET status='sending',attempt_count=messenger_worker_shipment_report_schedule_runs.attempt_count+1,error_code=NULL,updated_at=excluded.updated_at " +
      "WHERE (messenger_worker_shipment_report_schedule_runs.status='failed' OR " +
      "(messenger_worker_shipment_report_schedule_runs.status='sending' AND messenger_worker_shipment_report_schedule_runs.updated_at<?)) " +
      'AND messenger_worker_shipment_report_schedule_runs.attempt_count<6',
    ).bind(crypto.randomUUID(), schedule.organization_id, schedule.id, window.key, nowText, nowText, staleBefore).run();
    if (!Number(claim.meta?.changes || 0)) continue;
    try {
      const digest = await buildShipmentReportDigest(db, schedule.organization_id, schedule.report_type, {
        clientId: schedule.client_id,
        shipmentId: schedule.shipment_id,
        options: JSON.parse(schedule.options_json || '{}'),
      }, now);
      if (!digest.totals.shipments) {
        await db.prepare(
          "UPDATE messenger_worker_shipment_report_schedule_runs SET status='skipped',error_code='NO_REPORT_ROWS',updated_at=? WHERE schedule_id=? AND report_date=? AND status='sending'",
        ).bind(nowText, schedule.id, window.key).run();
        continue;
      }
      const ids = await sendDigest(db, env, schedule, digest);
      const sentAt = nowIso();
      await db.prepare(
        "UPDATE messenger_worker_shipment_report_schedule_runs SET status='sent',external_message_ids=?,error_code=NULL,sent_at=?,updated_at=? WHERE schedule_id=? AND report_date=? AND status='sending'",
      ).bind(JSON.stringify(ids), sentAt, sentAt, schedule.id, window.key).run();
    } catch (error) {
      const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 96) : 'SHIPMENT_REPORT_SCHEDULE_FAILED';
      await db.prepare(
        "UPDATE messenger_worker_shipment_report_schedule_runs SET status='failed',error_code=?,updated_at=? WHERE schedule_id=? AND report_date=? AND status='sending'",
      ).bind(code, nowIso(), schedule.id, window.key).run();
    }
  }
};
