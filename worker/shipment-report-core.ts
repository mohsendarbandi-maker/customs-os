export type ShipmentReportCategory = 'done' | 'progress' | 'pending' | 'blocker';

export interface ShipmentReportItem {
  title: string;
  detail?: string;
  note?: string | null;
  category: ShipmentReportCategory;
  phase: 'declaration' | 'customs' | 'exit' | 'finance';
}

export interface ShipmentReportData {
  reportDate: string;
  shipment: {
    id: string;
    displayName: string;
    billOfLadingNo: string | null;
    shippingLine: string | null;
    clientName: string | null;
    caseNumber: string | null;
    warehouseReceiptNo: string | null;
    customsOfficeName: string | null;
    customsOfficeCode: string | null;
    kottajNumber: string | null;
    declarationDate: string | null;
    customsPath: string | null;
    customsRegime: string | null;
    cargoDescription: string | null;
    tariffCode: string | null;
    sataCode: string | null;
    totalDutiesIrr: number | null;
    financeStatus: string | null;
    shipPassed: boolean;
    declarationId: string | null;
  };
  milestones: { declared: boolean; permitIssued: boolean };
  items: ShipmentReportItem[];
}

export interface ShipmentReportOptions {
  statuses?: ShipmentReportCategory[];
  showDate?: boolean;
  showCottage?: boolean;
  showRoute?: boolean;
  showAmounts?: boolean;
  showNotes?: boolean;
}

export interface ShipmentReportStatement {
  bind(...values: unknown[]): ShipmentReportStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
export interface ShipmentReportDatabase {
  prepare(sql: string): ShipmentReportStatement;
}

type Row = Record<string, unknown>;
const isRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const objectValue = (value: unknown): Row => {
  if (isRecord(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return {};
  try { const parsed: unknown = JSON.parse(value); return isRecord(parsed) ? parsed : {}; }
  catch { return {}; }
};
const text = (value: unknown): string => value == null ? '' : String(value).trim();
const bool = (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 'true';
const money = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const parsed = Number(String(value).replace(/[٬,\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};
const fa = (value: unknown): string => new Intl.NumberFormat('fa-IR').format(Number(value || 0));
const jalaliToday = (value = new Date()): string =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(value);

const DONE = new Set([
  'completed','approved','registered','received','paid','sampled','not_required',
  'not_needed','closed','success','done','true','1',
]);
const PROGRESS = new Set([
  'in_progress','scheduled','sent','processing','requested','submitted','in_review',
  'under_review','partial','ready_for_review','ready','cash','bank_guarantee','mixed',
]);
const BLOCKER = new Set(['blocked','rejected','failed','denied','error','action_required','invalid']);
export const classifyShipmentReportStatus = (value: unknown): ShipmentReportCategory | null => {
  if (value === true || value === 1) return 'done';
  if (value === false || value === 0) return 'pending';
  const normalized = text(value).toLowerCase();
  if (!normalized) return null;
  if (DONE.has(normalized)) return 'done';
  if (PROGRESS.has(normalized)) return 'progress';
  if (BLOCKER.has(normalized)) return 'blocker';
  if (['not_requested','not_sent','pending','required','waiting','draft','unpaid','unregistered'].includes(normalized)) return 'pending';
  return null;
};
const statusLabel = (value: unknown): string => {
  const labels: Record<string, string> = {
    completed: 'انجام شد', approved: 'تأیید شد', registered: 'ثبت شد',
    received: 'دریافت شد', paid: 'پرداخت شد', sampled: 'نمونه‌گیری شد',
    not_required: 'نیازی نیست', not_needed: 'نیازی نیست', closed: 'بسته شد',
    success: 'موفق', done: 'انجام شد', in_progress: 'در حال انجام',
    scheduled: 'زمان‌بندی شد', sent: 'ارسال شد', processing: 'در حال پردازش',
    requested: 'درخواست شد', submitted: 'ارسال برای بررسی', in_review: 'در حال بررسی',
    under_review: 'در حال بررسی', partial: 'ناقص', blocked: 'دارای مانع',
    rejected: 'رد شد', failed: 'ناموفق', denied: 'رد شد', error: 'خطا',
    action_required: 'نیازمند اقدام', not_requested: 'در انتظار درخواست',
    not_sent: 'ارسال نشده', pending: 'در انتظار اقدام', required: 'الزامی',
    waiting: 'در انتظار', draft: 'پیش‌نویس', unpaid: 'پرداخت نشده',
    unregistered: 'ثبت نشده', ready: 'آماده اقدام', not_ready: 'آماده نیست',
    cash: 'روش نقدی انتخاب شد', bank_guarantee: 'روش ضمانت‌نامه انتخاب شد', mixed: 'روش ترکیبی انتخاب شد',
    red: 'قرمز', green: 'سبز',
  };
  const raw = text(value).toLowerCase();
  return labels[raw] || text(value);
};

const SHIPMENT_SQL =
  'SELECT s.id AS shipment_id,s.display_name,s.bill_of_lading_no,s.shipping_line,s.current_status,' +
  's.finance_status,s.ship_passed,s.updated_at,' +
  'cl.name AS client_name,c.case_number,c.warehouse_receipt_no,' +
  'd.id AS declaration_id,d.kottaj_number,d.declaration_date,d.workflow_stage AS declaration_workflow_stage,' +
  'd.customs_regime,d.customs_path,d.total_duties_irr,d.customs_office_id,' +
  'co.name AS customs_office_name,co.code AS customs_office_code,' +
  'sc.vessel_type,sc.cargo_description,sc.tariff_code,sc.sata_code,' +
  'w.current_stage,w.evaluation_state,w.expertise_state,w.cashier_state,w.loading_permit_state,' +
  'w.exit_state,w.port_charges_state,w.notes AS workflow_notes ' +
  'FROM shipments s ' +
  'LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
  'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id ' +
  'LEFT JOIN customs_declarations d ON d.id=(' +
    'SELECT d2.id FROM customs_declarations d2 WHERE d2.shipment_id=s.id AND d2.organization_id=s.organization_id ' +
    'ORDER BY d2.created_at DESC,d2.id DESC LIMIT 1) ' +
  'LEFT JOIN customs_offices co ON co.id=d.customs_office_id ' +
  'LEFT JOIN shipment_customs_data sc ON sc.shipment_id=s.id AND sc.organization_id=s.organization_id ' +
  'LEFT JOIN customs_declaration_workflow w ON w.declaration_id=d.id AND w.organization_id=s.organization_id ';

const addItem = (
  items: ShipmentReportItem[],
  title: string,
  category: ShipmentReportCategory | null,
  phase: ShipmentReportItem['phase'],
  detail?: string,
  note?: string | null,
) => {
  if (!category) return;
  items.push({ title, category, phase, ...(detail ? { detail } : {}), ...(note ? { note } : {}) });
};
const addEnum = (
  items: ShipmentReportItem[],
  title: string,
  value: unknown,
  phase: ShipmentReportItem['phase'],
  detail?: string,
) => {
  const category = classifyShipmentReportStatus(value);
  if (!category) return;
  addItem(items, title, category, phase, detail || statusLabel(value));
};
const addBoolean = (
  items: ShipmentReportItem[],
  title: string,
  value: unknown,
  phase: ShipmentReportItem['phase'],
  enabled = true,
) => {
  if (!enabled || value == null) return;
  addItem(items, title, bool(value) ? 'done' : 'pending', phase, bool(value) ? 'انجام شد' : 'در انتظار اقدام');
};

const buildItems = async (
  db: ShipmentReportDatabase,
  organizationId: string,
  declarationId: string,
  row: Row,
  permitIssued: boolean,
): Promise<ShipmentReportItem[]> => {
  const items: ShipmentReportItem[] = [];
  if (declarationId) addItem(items, 'اظهار شد', 'done', 'declaration');
  else {
    addItem(items, 'اظهارنامه ثبت نشده', 'pending', 'declaration');
    return items;
  }
  const evaluation = objectValue(row.evaluation_state);
  const expertise = objectValue(row.expertise_state);
  const standard = objectValue(expertise.standard);
  const cashier = objectValue(row.cashier_state);
  const permit = objectValue(row.loading_permit_state);
  const exit = objectValue(row.exit_state);
  const port = objectValue(row.port_charges_state);

  if (!permitIssued) {
    addEnum(items, 'ارزیابی', evaluation.status, 'customs',
      evaluation.evaluator_number ? 'شماره ارزیاب: ' + text(evaluation.evaluator_number) : undefined);
    addEnum(items, 'نوبت کارشناسی', expertise.appointment_status, 'customs',
      expertise.appointment_number ? 'شماره نوبت: ' + text(expertise.appointment_number) : undefined);
    addEnum(items, 'مجوز راهداری', expertise.road_authority_status, 'customs');
    addEnum(items, 'قرنطینه / حفظ نباتات', expertise.plant_quarantine_status, 'customs');

    addEnum(items, 'بررسی کارشناس استاندارد', standard.expert_review, 'customs');
    const standardRequired = text(standard.expert_review) !== 'not_required';
    addEnum(items, 'بازدید / نمونه‌گیری استاندارد', standard.inspection_status, 'customs');
    if (standardRequired && standard.inspection_status && text(standard.inspection_status) !== 'not_required') {
      addBoolean(items, 'پرداخت هزینه بازرسی', standard.inspection_paid, 'customs');
      addEnum(items, 'فاکتور بازرسی', standard.inspection_invoice_status || (bool(standard.inspection_invoice_received) ? 'received' : 'pending'), 'customs');
    }
    addEnum(items, 'وضعیت نمونه استاندارد', standard.sample_status, 'customs');
    if (standardRequired && text(standard.sample_status) !== 'not_required') {
      addBoolean(items, 'بارگذاری نتیجه آزمایش', standard.results_uploaded, 'customs');
      addBoolean(items, 'پرداخت کارمزد استاندارد', standard.standard_fee_paid, 'customs');
      addBoolean(items, 'اطلاع‌رسانی به استاندارد', standard.standard_notified, 'customs');
    }

    addEnum(items, 'تسویه صندوق', cashier.method, 'customs',
      cashier.cash_paid_irr != null ? 'مبلغ نقدی: ' + fa(cashier.cash_paid_irr) + ' ریال' :
        (cashier.guarantee_reference ? 'شماره مرجع ضمانت‌نامه: ' + text(cashier.guarantee_reference) : undefined));
    addEnum(items, 'درخواست تبصره ۲ منطقه آزاد', permit.clause2_request_status, 'customs');
    addEnum(items, 'مجوز سازمان امور مالیاتی', permit.tax_permission_status, 'customs');
    addEnum(items, 'منشأ ارز / بانک مرکزی', permit.central_bank_status, 'customs');
    if (text(permit.sata_code)) addItem(items, 'کد ساتا', 'done', 'customs', text(permit.sata_code));
  } else {
    addItem(items, 'پروانه شد', 'done', 'customs');
  }

  const checklist = await db.prepare(
    'SELECT item_key,item_label,completed,note,sort_order,is_active FROM declaration_checklist_items ' +
    'WHERE declaration_id=? AND organization_id=? ORDER BY sort_order,item_label,item_key',
  ).bind(declarationId, organizationId).all<Row>();
  if (!permitIssued) {
    for (const item of checklist.results) {
      if (item.is_active === 0 || item.is_active === false) continue;
      addItem(items, text(item.item_label) || text(item.item_key),
        bool(item.completed) ? 'done' : 'pending', 'customs', undefined, text(item.note) || null);
    }
  }

  const exitChecklist = await db.prepare(
    'SELECT item_key,completed FROM declaration_exit_checklist_items WHERE declaration_id=? AND organization_id=? ORDER BY item_key',
  ).bind(declarationId, organizationId).all<Row>();
  const exitLabels: Record<string, string> = {
    warehouse_invoice_initial: 'صورت‌حساب انبارداری اولیه',
    warehouse_invoice_supplement: 'صورت‌حساب انبارداری متمم',
    transport_power_of_attorney: 'وکالت حمل',
  };
  for (const item of exitChecklist.results) {
    addItem(items, exitLabels[text(item.item_key)] || text(item.item_key),
      bool(item.completed) ? 'done' : 'pending', 'exit');
  }

  if (!permitIssued) {
    addEnum(items, 'اجازه بارگیری در درب خروج', exit.loading_permission_status, 'exit');
  }
  addEnum(items, 'ثبت مالی در درب خروج', exit.financial_registration_status, 'exit');
  if (bool(exit.weighbridge_required)) addBoolean(items, 'پرداخت دیماند باسکول', exit.weighbridge_paid, 'exit');
  if (text(exit.loading_completed_at)) addItem(items, 'اتمام بارگیری', 'done', 'exit', text(exit.loading_completed_at));

  addEnum(items, 'پیگیری بیمه‌نامه', port.insurance_followup_status, 'exit');
  addEnum(items, 'وضعیت پرداخت صورت‌حساب اولیه', port.initial_invoice_status, 'exit');
  addEnum(items, 'وضعیت تأیید وکالت حمل', port.transport_power_of_attorney_status, 'exit');
  if (text(port.supplemental_invoice_status)) addEnum(items, 'صورت‌حساب انبارداری متمم', port.supplemental_invoice_status, 'exit');
  if (text(port.warehouse_receipt_date)) addItem(items, 'تاریخ قبض انبار', 'done', 'exit', text(port.warehouse_receipt_date));
  if (text(port.insurance_issue_date)) addItem(items, 'تاریخ بیمه‌نامه', 'done', 'exit', text(port.insurance_issue_date));
  if (text(port.loading_form_received_at)) addItem(items, 'فرم بارگیری دریافت شد', 'done', 'exit', text(port.loading_form_received_at));
  if (text(port.loading_started_at)) addItem(items, 'بارگیری آغاز شد', 'done', 'exit', text(port.loading_started_at));
  if (text(port.last_truck_loaded_at)) addItem(items, 'آخرین کامیون بارگیری شد', 'done', 'exit', text(port.last_truck_loaded_at));

  const financeStatus = text(row.finance_status);
  if (financeStatus === 'closed') addItem(items, 'تسویه مالی', 'done', 'finance', 'تسویه بسته شد');
  else if (financeStatus === 'ready') addItem(items, 'تسویه مالی', 'progress', 'finance', 'آماده اقدام مالی');
  else if (financeStatus === 'not_ready') addItem(items, 'تسویه مالی', 'pending', 'finance', 'در انتظار آماده‌سازی مالی');

  if (bool(row.ship_passed)) addItem(items, 'درب خروج ثبت شد', 'done', 'exit');
  return items;
};

const dateText = (value: unknown): string => text(value) || '—';
const jalaliDate = (value: unknown): string => {
  const parsed = text(value);
  if (!parsed) return '';
  const date = new Date(parsed.length === 10 ? parsed + 'T12:00:00Z' : parsed);
  if (Number.isNaN(date.getTime())) return parsed;
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
};

export const buildShipmentReportData = async (
  db: ShipmentReportDatabase,
  organizationId: string,
  shipmentId: string,
): Promise<ShipmentReportData | null> => {
  const row = await db.prepare(
    SHIPMENT_SQL + ' WHERE s.id=? AND s.organization_id=? LIMIT 1',
  ).bind(shipmentId, organizationId).first<Row>();
  if (!row) return null;
  const declarationId = text(row.declaration_id);
  const exit = objectValue(row.exit_state);
  const permitIssued = declarationId !== '' && text(exit.loading_permission_status) === 'approved';
  const items = await buildItems(db, organizationId, declarationId, row, permitIssued);
  return {
    reportDate: jalaliToday(),
    shipment: {
      id: text(row.shipment_id),
      displayName: text(row.display_name) || text(row.bill_of_lading_no) || 'محموله',
      billOfLadingNo: text(row.bill_of_lading_no) || null,
      shippingLine: text(row.shipping_line) || null,
      clientName: text(row.client_name) || null,
      caseNumber: text(row.case_number) || null,
      warehouseReceiptNo: text(row.warehouse_receipt_no) || null,
      customsOfficeName: text(row.customs_office_name) || null,
      customsOfficeCode: text(row.customs_office_code) || null,
      kottajNumber: text(row.kottaj_number) || null,
      declarationDate: text(row.declaration_date) || null,
      customsPath: text(row.customs_path) || null,
      customsRegime: text(row.customs_regime) || null,
      cargoDescription: text(row.cargo_description) || null,
      tariffCode: text(row.tariff_code) || null,
      sataCode: text(row.sata_code) || null,
      totalDutiesIrr: money(row.total_duties_irr),
      financeStatus: text(row.finance_status) || null,
      shipPassed: bool(row.ship_passed),
      declarationId: declarationId || null,
    },
    milestones: { declared: !!declarationId, permitIssued },
    items,
  };
};

export const formatShipmentReport = (
  data: ShipmentReportData,
  options: ShipmentReportOptions = {},
): string => {
  const showDate = options.showDate !== false;
  const showCottage = options.showCottage !== false;
  const showRoute = options.showRoute !== false;
  const showAmounts = options.showAmounts !== false;
  const showNotes = options.showNotes === true;
  const selectedStatuses = options.statuses && options.statuses.length ? new Set(options.statuses) : null;
  const lines = [
    '📋 گزارش محموله',
    ...(showDate ? ['📅 تاریخ گزارش: ' + data.reportDate] : []),
    '🏢 صاحب کالا: ' + (data.shipment.clientName || 'ثبت نشده'),
    '🚢 محموله: ' + data.shipment.displayName,
    ...(data.shipment.billOfLadingNo ? ['بارنامه: ' + data.shipment.billOfLadingNo] : []),
    ...(data.shipment.shippingLine ? ['خط کشتیرانی: ' + data.shipment.shippingLine] : []),
    ...(showCottage ? [
      'شماره کوتاژ: ' + (data.shipment.kottajNumber || 'ثبت نشده'),
      'تاریخ اظهار: ' + (data.shipment.declarationDate ? jalaliDate(data.shipment.declarationDate) : 'ثبت نشده'),
    ] : []),
    ...(showRoute ? [
      'مسیر گمرکی: ' + (data.shipment.customsPath === 'red' ? 'قرمز' : data.shipment.customsPath === 'green' ? 'سبز' : data.shipment.customsPath || 'ثبت نشده'),
      'گمرک: ' + (data.shipment.customsOfficeName || 'ثبت نشده'),
      ...(data.shipment.customsOfficeCode ? ['کد گمرک: ' + data.shipment.customsOfficeCode] : []),
      ...(data.shipment.tariffCode ? ['کد تعرفه: ' + data.shipment.tariffCode] : []),
    ] : []),
    ...(showAmounts && data.shipment.totalDutiesIrr != null ? ['حقوق ورودی ثبت‌شده: ' + fa(data.shipment.totalDutiesIrr) + ' ریال'] : []),
  ];
  const order: ShipmentReportCategory[] = ['done', 'progress', 'pending', 'blocker'];
  const labels: Record<ShipmentReportCategory, string> = {
    done: '✅ انجام شده',
    progress: '🔄 در حال انجام',
    pending: '⏳ در انتظار اقدام',
    blocker: '⚠️ موانع / نیازمند پیگیری',
  };
  for (const category of order) {
    if (selectedStatuses && !selectedStatuses.has(category)) continue;
    const items = data.items.filter(item => item.category === category);
    if (!items.length) continue;
    lines.push('', labels[category]);
    for (const item of items) {
      lines.push('- ' + item.title + (item.detail ? ': ' + item.detail : ''));
      if (showNotes && item.note) lines.push('  توضیحات: ' + item.note);
    }
  }
  if (data.shipment.declarationId === null) lines.push('', 'اظهارنامه برای این محموله هنوز ثبت نشده است.');
  const visibleItems = data.items.filter(item => !selectedStatuses || selectedStatuses.has(item.category));
  if (!visibleItems.length) lines.push('', 'موردی برای نمایش در وضعیت‌های انتخاب‌شده وجود ندارد.');
  return lines.join('\n').slice(0, 3900);
};

export const listShipmentReportShipments = async (
  db: ShipmentReportDatabase,
  organizationId: string,
): Promise<Row[]> => {
  const rows = await db.prepare(
    'SELECT s.id,s.display_name,s.bill_of_lading_no,s.shipping_line,s.current_status,s.finance_status,' +
    'cl.name AS client_name,d.kottaj_number,d.declaration_date,d.id AS declaration_id,s.updated_at ' +
    'FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
    'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id ' +
    'LEFT JOIN customs_declarations d ON d.id=(' +
      'SELECT d2.id FROM customs_declarations d2 WHERE d2.shipment_id=s.id AND d2.organization_id=s.organization_id ' +
      'ORDER BY d2.created_at DESC,d2.id DESC LIMIT 1) ' +
    'WHERE s.organization_id=? AND COALESCE(s.current_status,\'\')<>\'cancelled\' ' +
    'ORDER BY s.updated_at DESC,s.id LIMIT 500',
  ).bind(organizationId).all<Row>();
  return rows.results;
};
