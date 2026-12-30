export type ShipmentReportCategory = 'done' | 'progress' | 'pending' | 'blocker';
export type ShipmentReportPhase = 'pre' | 'customs' | 'exit' | 'finance';

export interface ShipmentReportItem {
  key: string;
  title: string;
  detail?: string;
  note?: string | null;
  category: ShipmentReportCategory;
  phase: ShipmentReportPhase;
  group?: string;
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
    warehouseReceiptDate: string | null;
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
    customsValueIrr: number | null;
    importDutyRate: number | null;
    importDutyIrr: number | null;
    vatIrr: number | null;
    totalPayableIrr: number | null;
    financeStatus: string | null;
    finalSettlementStatus: string | null;
    finalSettlementAmountIrr: number | null;
    shipPassed: boolean;
    declarationId: string | null;
    registrationOrderNo: string | null;
    registrationOrderDate: string | null;
    registrationOrderStatus: string | null;
    paymentInstrumentCode: string | null;
    vesselType: string | null;
    unloadingDate: string | null;
    releaseStatus: string | null;
    releaseInvoiceNo: string | null;
    releaseInvoiceDate: string | null;
    releaseInvoicePaymentStatus: string | null;
    transportDocumentsStatus: string | null;
    electronicReleaseNo: string | null;
    invoiceAmount: number | null;
    invoiceCurrency: string | null;
    originCountry: string | null;
    transactionCountry: string | null;
    inspectorNumber: string | null;
    currentStatus: string | null;
    nextAction: string | null;
  };
  milestones: { declared: boolean; permitIssued: boolean };
  items: ShipmentReportItem[];
}

export interface ShipmentReportOptions {
  statuses?: ShipmentReportCategory[];
  statusFilter?: 'all' | ShipmentReportCategory;
  fields?: Record<string, boolean>;
  companyFields?: Record<string, boolean>;
  items?: Record<string, boolean>;
  order?: string[];
  phases?: ShipmentReportPhase[];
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
  const parsed = Number(String(value).replace(/[٬,\\s]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
};
const fa = (value: unknown): string => new Intl.NumberFormat('fa-IR').format(Number(value || 0));
const jalaliToday = (value = new Date()): string =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(value);

const DONE = new Set([
  'completed','approved','registered','received','paid','sampled','not_required',
  'not_needed','closed','success','done','true','1','uploaded','verified','released',
  'issued','settled','delivered',
]);
const PROGRESS = new Set([
  'in_progress','scheduled','sent','processing','requested','submitted','in_review',
  'under_review','partial','ready_for_review','ready','cash','bank_guarantee','mixed','review',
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
  if (['not_requested','not_sent','pending','required','waiting','draft','unpaid','unregistered','not_ready','awaiting_sata'].includes(normalized)) return 'pending';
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
    unregistered: 'ثبت نشده', ready: 'آماده', not_ready: 'آماده نیست',
    cash: 'روش نقدی انتخاب شد', bank_guarantee: 'روش ضمانت‌نامه انتخاب شد',
    mixed: 'روش ترکیبی انتخاب شد', red: 'قرمز', green: 'سبز',
    uploaded: 'بارگذاری شد', verified: 'تأیید سیستمی شد', released: 'ترخیص شد',
    issued: 'صادر شد', settled: 'تسویه شد', delivered: 'تحویل شد', review: 'در حال بررسی',
    awaiting_sata: 'در انتظار کد ساتا',
  };
  const raw = text(value).toLowerCase();
  return labels[raw] || text(value);
};
const shipmentDocumentTypeLabel = (value: unknown): string => {
  const labels: Record<string, string> = {
    BILL_OF_LADING: 'بارنامه',
    CUSTOMS_DECLARATION_PRINT: 'نسخه اظهارنامه گمرکی',
    WAREHOUSE_RECEIPT: 'قبض انبار',
    CERTIFICATE_OF_ORIGIN: 'گواهی مبدأ',
    PAYMENT_TOOL: 'ابزار پرداخت',
    REGISTRATION_ORDER: 'ثبت سفارش',
    INSURANCE_POLICY: 'بیمه‌نامه',
    COMMERCIAL_INVOICE: 'فاکتور تجاری',
    PROFORMA_INVOICE: 'پروفرما',
    PACKING_LIST: 'لیست بسته‌بندی',
    OTHER: 'سند محموله',
  };
  const type = text(value).toUpperCase();
  return labels[type] || (type ? type.replace(/_/g, ' ') : 'سند محموله');
};
const extractionLabel = (value: unknown): string => {
  const labels: Record<string, string> = {
    completed: 'استخراج اطلاعات تکمیل شد',
    pending: 'استخراج در انتظار انجام',
    processing: 'استخراج در حال انجام',
    failed: 'استخراج ناموفق؛ بررسی دستی لازم است',
    not_requested: 'استخراج درخواست نشده',
  };
  return labels[text(value).toLowerCase()] || '';
};

const SHIPMENT_SQL =
  'SELECT s.id AS shipment_id,s.display_name,s.bill_of_lading_no,s.shipping_line,s.current_status,' +
  's.finance_status,s.finance_closed_at,s.final_settlement_status,s.final_settlement_amount_irr,' +
  's.ship_passed,s.updated_at,s.release_status AS shipment_release_status,s.release_invoice_no,' +
  's.release_invoice_date,s.electronic_release_no,s.transport_documents_status,s.release_invoice_payment_status,' +
  'cl.name AS client_name,c.case_number,c.registration_order_no AS case_registration_order_no,c.proforma_no AS case_proforma_no,' +
  'c.vessel_type AS case_vessel_type,c.cargo_description AS case_cargo_description,c.tariff_code AS case_tariff_code,' +
  'c.origin_country_code AS case_origin_country,c.transaction_country_code AS case_transaction_country,c.customs_regime AS case_customs_regime,' +
  'c.warehouse_receipt_no AS case_warehouse_receipt_no,' +
  'c.warehouse_receipt_date AS case_warehouse_receipt_date,c.unloading_date,c.release_status AS case_release_status,' +
  'c.invoice_amount AS case_invoice_amount,c.invoice_currency AS case_invoice_currency,' +
  'c.customs_value_irr AS case_customs_value_irr,c.import_duty_rate AS case_import_duty_rate,' +
  'c.import_duty_irr AS case_import_duty_irr,c.vat_irr AS case_vat_irr,c.total_payable_irr AS case_total_payable_irr,' +
  'd.id AS declaration_id,d.kottaj_number,d.declaration_date,d.workflow_stage AS declaration_workflow_stage,' +
  'd.customs_regime,d.customs_path,d.total_duties_irr,d.customs_office_id,' +
  'co.name AS customs_office_name,co.code AS customs_office_code,' +
  'sc.vessel_type,sc.registration_order_no AS sc_registration_order_no,' +
  'sc.registration_order_date_shamsi,sc.warehouse_receipt_no AS sc_warehouse_receipt_no,' +
  'sc.warehouse_receipt_date_shamsi,sc.cargo_description,sc.origin_country,sc.transaction_country,' +
  'sc.tariff_code AS sc_tariff_code,sc.customs_regime AS sc_customs_regime,sc.sata_code AS sc_sata_code,sc.invoice_amount AS sc_invoice_amount,' +
  'sc.invoice_currency AS sc_invoice_currency,sc.proforma_no AS sc_proforma_no,sc.invoice_no AS sc_invoice_no,' +
  'ro.order_number,ro.order_date,ro.status AS registration_order_status,ro.payment_instrument_code,' +
  'w.current_stage,w.evaluation_state,w.expertise_state,w.cashier_state,w.loading_permit_state,' +
  'w.exit_state,w.port_charges_state,w.notes AS workflow_notes ' +
  'FROM shipments s ' +
  'LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
  'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id ' +
  'LEFT JOIN customs_declarations d ON d.id=(' +
    'SELECT d2.id FROM customs_declarations d2 WHERE d2.shipment_id=s.id AND d2.organization_id=s.organization_id ' +
    'ORDER BY d2.created_at DESC,d2.id DESC LIMIT 1) ' +
  'LEFT JOIN shipment_customs_data sc ON sc.shipment_id=s.id AND sc.organization_id=s.organization_id ' +
  'LEFT JOIN customs_offices co ON co.id=COALESCE(d.customs_office_id,s.customs_office_id,sc.customs_office_id) AND co.organization_id=s.organization_id ' +
  'LEFT JOIN registration_orders ro ON ro.id=s.registration_order_id AND ro.organization_id=s.organization_id ' +
  'LEFT JOIN customs_declaration_workflow w ON w.declaration_id=d.id AND w.organization_id=s.organization_id ';

const addItem = (
  items: ShipmentReportItem[],
  key: string,
  title: string,
  category: ShipmentReportCategory | null,
  phase: ShipmentReportPhase,
  detail?: string,
  note?: string | null,
  group?: string,
) => {
  if (!category) return;
  items.push({ key, title, category, phase, ...(detail ? { detail } : {}), ...(note ? { note } : {}), ...(group ? { group } : {}) });
};
const addEnum = (
  items: ShipmentReportItem[],
  key: string,
  title: string,
  value: unknown,
  phase: ShipmentReportPhase,
  detail?: string,
  group?: string,
) => {
  const category = classifyShipmentReportStatus(value);
  if (!category) return;
  addItem(items, key, title, category, phase, detail || statusLabel(value), undefined, group);
};
const addBoolean = (
  items: ShipmentReportItem[],
  key: string,
  title: string,
  value: unknown,
  phase: ShipmentReportPhase,
  enabled = true,
) => {
  if (!enabled || value == null) return;
  addItem(items, key, title, bool(value) ? 'done' : 'pending', phase, bool(value) ? 'انجام شد' : 'در انتظار اقدام');
};

const buildItems = async (
  db: ShipmentReportDatabase,
  organizationId: string,
  declarationId: string,
  row: Row,
  permitIssued: boolean,
): Promise<ShipmentReportItem[]> => {
  const items: ShipmentReportItem[] = [];
  const registrationNo = text(row.order_number) || text(row.sc_registration_order_no) || text(row.case_registration_order_no);
  const registrationDate = text(row.registration_order_date_shamsi) || text(row.order_date);
  const registrationStatus = text(row.registration_order_status);

  if (text(row.shipment_release_status) || text(row.case_release_status)) {
    addEnum(items, 'pre:release', 'ترخیصیه', row.shipment_release_status || row.case_release_status, 'pre', '', 'اسناد و ترخیصیه');
  }
  if (text(row.transport_documents_status)) {
    const raw = text(row.transport_documents_status).toLowerCase();
    const category = raw === 'ready' ? 'progress' : classifyShipmentReportStatus(raw);
    addItem(items, 'pre:transport_documents', 'اسناد حمل', category, 'pre',
      raw === 'ready' ? 'آماده است' : statusLabel(raw), undefined, 'اسناد و ترخیصیه');
  }
  if (text(row.release_invoice_payment_status)) {
    addEnum(items, 'pre:release_invoice_payment', 'صورتحساب ترخیصیه', row.release_invoice_payment_status, 'pre',
      text(row.release_invoice_no) ? 'شماره صورتحساب: ' + text(row.release_invoice_no) : undefined, 'اسناد و ترخیصیه');
  }
  if (text(row.electronic_release_no)) {
    addItem(items, 'pre:electronic_release', 'شماره ترخیصیه الکترونیکی', 'done', 'pre', text(row.electronic_release_no), undefined, 'اسناد و ترخیصیه');
  }
  if (text(row.release_invoice_no)) {
    addItem(items, 'pre:release_invoice', 'شماره صورتحساب ترخیصیه', 'done', 'pre', text(row.release_invoice_no), undefined, 'اسناد و ترخیصیه');
  }
  if (registrationNo || registrationStatus) {
    addItem(items, 'pre:registration_order', 'ثبت سفارش',
      classifyShipmentReportStatus(registrationStatus || (registrationNo ? 'verified' : 'pending')),
      'pre',
      [registrationNo ? 'شماره: ' + registrationNo : '', registrationDate ? 'تاریخ: ' + registrationDate : '',
        registrationStatus ? 'وضعیت: ' + statusLabel(registrationStatus) : ''].filter(Boolean).join(' · '),
      undefined, 'اسناد صاحب کالا');
  }
  const paymentInstrumentCode = text(row.payment_instrument_code);
  if (paymentInstrumentCode) {
    addItem(items, 'pre:payment_tool', 'ابزار پرداخت', 'done', 'pre', paymentInstrumentCode, undefined, 'اسناد صاحب کالا');
  }
  const warehouseNo = text(row.sc_warehouse_receipt_no) || text(row.case_warehouse_receipt_no);
  const warehouseDate = text(row.warehouse_receipt_date_shamsi) || text(row.case_warehouse_receipt_date);
  if (warehouseNo || warehouseDate) {
    addItem(items, 'pre:warehouse_receipt', 'قبض انبار',
      warehouseNo ? 'done' : 'pending', 'pre',
      [warehouseNo ? 'شماره: ' + warehouseNo : 'شماره قبض انبار ثبت نشده',
        warehouseDate ? 'تاریخ: ' + warehouseDate : ''].filter(Boolean).join(' · '),
      undefined, 'اسناد صاحب کالا');
  }
  if (text(row.bill_of_lading_no)) {
    addItem(items, 'pre:bill_of_lading', 'بارنامه', 'done', 'pre', text(row.bill_of_lading_no), undefined, 'اسناد حمل');
  }
  if (text(row.vessel_type)) {
    addItem(items, 'pre:vessel_type', 'نوع کشتی', 'done', 'pre', text(row.vessel_type), undefined, 'اطلاعات محموله');
  }
  const proformaNo = text(row.sc_proforma_no) || text(row.case_proforma_no);
  if (proformaNo) {
    addItem(items, 'pre:proforma', 'شماره پروفرما', 'done', 'pre', proformaNo, undefined, 'اسناد صاحب کالا');
  }
  if (text(row.sc_invoice_no)) {
    addItem(items, 'pre:invoice', 'شماره فاکتور تجاری', 'done', 'pre', text(row.sc_invoice_no), undefined, 'اسناد صاحب کالا');
  }
  if (text(row.sc_sata_code)) {
    addItem(items, 'pre:sata', 'کد ساتا', 'done', 'pre', text(row.sc_sata_code), undefined, 'مجوزها');
  }

  const shipmentDocs = await db.prepare(
    'SELECT document_type,document_name,document_number,issue_date_shamsi,extraction_status,updated_at ' +
    'FROM shipment_documents WHERE shipment_id=? AND organization_id=? AND COALESCE(is_archived,0)=0 ' +
    'ORDER BY created_at,document_name LIMIT 100',
  ).bind(text(row.shipment_id), organizationId).all<Row>();
  for (const doc of shipmentDocs.results) {
    const type = text(doc.document_type).toUpperCase() || 'OTHER';
    const key = 'pre:shipment_document:' + type;
    const label = shipmentDocumentTypeLabel(type);
    const extraction = text(doc.extraction_status).toLowerCase();
    const category: ShipmentReportCategory = extraction === 'failed' ? 'blocker'
      : extraction === 'processing' || extraction === 'pending' ? 'progress' : 'done';
    const detail = [
      text(doc.document_name),
      text(doc.document_number) ? 'شماره: ' + text(doc.document_number) : '',
      text(doc.issue_date_shamsi) ? 'تاریخ: ' + text(doc.issue_date_shamsi) : '',
      extractionLabel(extraction),
    ].filter(Boolean).join(' · ');
    addItem(items, key, label, category, 'pre', detail, undefined, 'فایل‌های محموله');
  }

  const customsDocs = await db.prepare(
    'SELECT document_type,display_name,document_number,issue_date_shamsi,status,updated_at ' +
    'FROM customs_documents WHERE shipment_id=? AND organization_id=? AND COALESCE(is_archived,0)=0 ' +
    'ORDER BY created_at,display_name LIMIT 100',
  ).bind(text(row.shipment_id), organizationId).all<Row>();
  for (const doc of customsDocs.results) {
    const type = text(doc.document_type).toUpperCase() || 'OTHER';
    const key = 'pre:customs_document:' + type;
    const label = shipmentDocumentTypeLabel(type);
    const detail = [
      text(doc.display_name),
      text(doc.document_number) ? 'شماره: ' + text(doc.document_number) : '',
      text(doc.issue_date_shamsi) ? 'تاریخ: ' + text(doc.issue_date_shamsi) : '',
    ].filter(Boolean).join(' · ');
    addItem(items, key, label, classifyShipmentReportStatus(doc.status) || 'progress',
      'pre', detail || statusLabel(doc.status), undefined, 'اسناد گمرکی');
  }

  if (declarationId) addItem(items, 'declaration:record', 'اظهارنامه', 'done', 'customs',
    text(row.kottaj_number) ? 'کوتاژ ' + text(row.kottaj_number) : 'ثبت اظهارنامه');
  else addItem(items, 'declaration:record', 'اظهارنامه', 'pending', 'customs', 'هنوز ثبت نشده است');

  if (!declarationId) return items;

  const evaluation = objectValue(row.evaluation_state);
  const expertise = objectValue(row.expertise_state);
  const standard = objectValue(expertise.standard);
  const cashier = objectValue(row.cashier_state);
  const permit = objectValue(row.loading_permit_state);
  const exit = objectValue(row.exit_state);
  const port = objectValue(row.port_charges_state);

  if (permitIssued) {
    addItem(items, 'customs:permit', 'پروانه شد', 'done', 'customs');
  } else {
    addEnum(items, 'customs:evaluation', 'ارزیابی کالا', evaluation.status, 'customs',
      evaluation.evaluator_number ? 'شماره ارزیاب: ' + text(evaluation.evaluator_number) : undefined, 'تشریفات گمرکی');
    addEnum(items, 'customs:appointment', 'نوبت کارشناسی', expertise.appointment_status, 'customs',
      expertise.appointment_number ? 'شماره نوبت: ' + text(expertise.appointment_number) : undefined, 'تشریفات گمرکی');
    addEnum(items, 'customs:road_authority', 'مجوز راهداری', expertise.road_authority_status, 'customs', undefined, 'مجوزها');
    addEnum(items, 'customs:plant_quarantine', 'قرنطینه / حفظ نباتات', expertise.plant_quarantine_status, 'customs', undefined, 'مجوزها');

    addEnum(items, 'customs:standard_review', 'بررسی کارشناس استاندارد', standard.expert_review, 'customs', undefined, 'استاندارد');
    const standardRequired = text(standard.expert_review) !== 'not_required';
    addEnum(items, 'customs:standard_inspection', 'بازدید / نمونه‌گیری استاندارد', standard.inspection_status, 'customs', undefined, 'استاندارد');
    if (standardRequired && standard.inspection_status && text(standard.inspection_status) !== 'not_required') {
      addBoolean(items, 'customs:inspection_paid', 'پرداخت هزینه بازرسی', standard.inspection_paid, 'customs');
      addEnum(items, 'customs:inspection_invoice', 'فاکتور بازرسی',
        standard.inspection_invoice_status || (bool(standard.inspection_invoice_received) ? 'received' : 'pending'),
        'customs', undefined, 'استاندارد');
    }
    addEnum(items, 'customs:sample_status', 'وضعیت نمونه استاندارد', standard.sample_status, 'customs', undefined, 'استاندارد');
    if (standardRequired && text(standard.sample_status) !== 'not_required') {
      addBoolean(items, 'customs:results_uploaded', 'بارگذاری نتیجه آزمایش', standard.results_uploaded, 'customs');
      addBoolean(items, 'customs:standard_fee_paid', 'پرداخت کارمزد استاندارد', standard.standard_fee_paid, 'customs');
      addBoolean(items, 'customs:standard_notified', 'اطلاع‌رسانی به استاندارد', standard.standard_notified, 'customs');
    }
    addEnum(items, 'customs:cashier', 'وضعیت صندوق', cashier.method, 'customs',
      cashier.cash_paid_irr != null ? 'مبلغ نقدی: ' + fa(cashier.cash_paid_irr) + ' ریال' :
        (cashier.guarantee_reference ? 'شماره مرجع ضمانت‌نامه: ' + text(cashier.guarantee_reference) : undefined), 'امور مالی گمرک');
    addEnum(items, 'customs:clause2', 'درخواست تبصره ۲ منطقه آزاد', permit.clause2_request_status, 'customs', undefined, 'مجوزها');
    addEnum(items, 'customs:tax_permission', 'مجوز سازمان امور مالیاتی', permit.tax_permission_status, 'customs', undefined, 'مجوزها');
    addEnum(items, 'customs:central_bank', 'منشأ ارز / بانک مرکزی', permit.central_bank_status, 'customs', undefined, 'مجوزها');
    if (text(permit.sata_code)) addItem(items, 'customs:sata', 'کد ساتا', 'done', 'customs', text(permit.sata_code), undefined, 'مجوزها');
  }

  const checklist = await db.prepare(
    'SELECT item_key,item_label,completed,note,sort_order,is_active FROM declaration_checklist_items ' +
    'WHERE declaration_id=? AND organization_id=? ORDER BY sort_order,item_label,item_key',
  ).bind(declarationId, organizationId).all<Row>();
  if (!permitIssued) {
    for (const item of checklist.results) {
      if (item.is_active === 0 || item.is_active === false) continue;
      const key = 'customs:checklist:' + text(item.item_key);
      addItem(items, key, text(item.item_label) || text(item.item_key),
        bool(item.completed) ? 'done' : 'pending', 'customs', undefined,
        text(item.note) || null, 'چک‌لیست گمرکی');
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
    const key = 'exit:checklist:' + text(item.item_key);
    addItem(items, key, exitLabels[text(item.item_key)] || text(item.item_key),
      bool(item.completed) ? 'done' : 'pending', 'exit', undefined, undefined, 'چک‌لیست درب خروج');
  }

  if (!permitIssued) {
    addEnum(items, 'exit:loading_permission', 'اجازه بارگیری در درب خروج', exit.loading_permission_status, 'exit');
  }
  addEnum(items, 'exit:financial_registration', 'ثبت مالی در درب خروج', exit.financial_registration_status, 'exit');
  if (bool(exit.weighbridge_required)) addBoolean(items, 'exit:weighbridge_paid', 'پرداخت دیماند باسکول', exit.weighbridge_paid, 'exit');
  if (text(exit.loading_completed_at)) addItem(items, 'exit:loading_completed', 'اتمام بارگیری', 'done', 'exit', text(exit.loading_completed_at));

  addEnum(items, 'exit:insurance_followup', 'پیگیری بیمه‌نامه', port.insurance_followup_status, 'exit');
  addEnum(items, 'exit:initial_invoice', 'وضعیت پرداخت صورت‌حساب اولیه', port.initial_invoice_status, 'exit');
  addEnum(items, 'exit:transport_power_of_attorney', 'وضعیت تأیید وکالت حمل', port.transport_power_of_attorney_status, 'exit');
  if (text(port.supplemental_invoice_status)) addEnum(items, 'exit:supplemental_invoice', 'صورت‌حساب انبارداری متمم', port.supplemental_invoice_status, 'exit');
  if (text(port.warehouse_receipt_date)) addItem(items, 'exit:warehouse_receipt_date', 'تاریخ قبض انبار', 'done', 'exit', text(port.warehouse_receipt_date));
  if (text(port.insurance_issue_date)) addItem(items, 'exit:insurance_issue_date', 'تاریخ بیمه‌نامه', 'done', 'exit', text(port.insurance_issue_date));
  if (text(port.loading_form_received_at)) addItem(items, 'exit:loading_form_received', 'فرم بارگیری دریافت شد', 'done', 'exit', text(port.loading_form_received_at));
  if (text(port.loading_started_at)) addItem(items, 'exit:loading_started', 'بارگیری آغاز شد', 'done', 'exit', text(port.loading_started_at));
  if (text(port.last_truck_loaded_at)) addItem(items, 'exit:last_truck_loaded', 'آخرین کامیون بارگیری شد', 'done', 'exit', text(port.last_truck_loaded_at));

  const financeStatus = text(row.finance_status);
  const finalSettlementStatus = text(row.final_settlement_status);
  if (financeStatus) {
    addEnum(items, 'finance:status', 'وضعیت تسویه مالی', financeStatus, 'finance',
      text(row.finance_closed_at) ? 'تاریخ تسویه: ' + text(row.finance_closed_at) : undefined);
  } else if (finalSettlementStatus && finalSettlementStatus !== 'not_required') {
    addEnum(items, 'finance:final_settlement', 'تسویه نهایی', finalSettlementStatus, 'finance',
      row.final_settlement_amount_irr != null ? 'مبلغ: ' + fa(row.final_settlement_amount_irr) + ' ریال' : undefined);
  }
  if (bool(row.ship_passed)) addItem(items, 'exit:ship_passed', 'درب خروج ثبت شد', 'done', 'exit');

  return items;
};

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
  const next = items.find(item => item.category === 'blocker') || items.find(item => item.category === 'pending');
  const registrationNo = text(row.order_number) || text(row.sc_registration_order_no) || text(row.case_registration_order_no);
  const registrationDate = text(row.registration_order_date_shamsi) || text(row.order_date);
  const warehouseReceiptNo = text(row.sc_warehouse_receipt_no) || text(row.case_warehouse_receipt_no);
  const warehouseReceiptDate = text(row.warehouse_receipt_date_shamsi) || text(row.case_warehouse_receipt_date);
  const financeStatus = text(row.finance_status) || text(row.final_settlement_status) || null;
  return {
    reportDate: jalaliToday(),
    shipment: {
      id: text(row.shipment_id),
      displayName: text(row.display_name) || text(row.bill_of_lading_no) || 'محموله',
      billOfLadingNo: text(row.bill_of_lading_no) || null,
      shippingLine: text(row.shipping_line) || null,
      clientName: text(row.client_name) || null,
      caseNumber: text(row.case_number) || null,
      warehouseReceiptNo: warehouseReceiptNo || null,
      warehouseReceiptDate: warehouseReceiptDate || null,
      customsOfficeName: text(row.customs_office_name) || null,
      customsOfficeCode: text(row.customs_office_code) || null,
      kottajNumber: text(row.kottaj_number) || null,
      declarationDate: text(row.declaration_date) || null,
      customsPath: text(row.customs_path) || null,
      customsRegime: text(row.customs_regime) || text(row.sc_customs_regime) || text(row.case_customs_regime) || null,
      cargoDescription: text(row.cargo_description) || text(row.case_cargo_description) || null,
      tariffCode: text(row.sc_tariff_code) || text(row.case_tariff_code) || text(row.tariff_code) || null,
      sataCode: text(row.sc_sata_code) || null,
      totalDutiesIrr: money(row.total_duties_irr),
      customsValueIrr: money(row.case_customs_value_irr),
      importDutyRate: money(row.case_import_duty_rate),
      importDutyIrr: money(row.case_import_duty_irr),
      vatIrr: money(row.case_vat_irr),
      totalPayableIrr: money(row.case_total_payable_irr),
      financeStatus,
      finalSettlementStatus: text(row.final_settlement_status) || null,
      finalSettlementAmountIrr: money(row.final_settlement_amount_irr),
      shipPassed: bool(row.ship_passed),
      declarationId: declarationId || null,
      registrationOrderNo: registrationNo || null,
      registrationOrderDate: registrationDate || null,
      registrationOrderStatus: text(row.registration_order_status) || null,
      paymentInstrumentCode: text(row.payment_instrument_code) || null,
      vesselType: text(row.vessel_type) || text(row.case_vessel_type) || null,
      unloadingDate: text(row.unloading_date) || null,
      releaseStatus: text(row.shipment_release_status) || text(row.case_release_status) || null,
      releaseInvoiceNo: text(row.release_invoice_no) || null,
      releaseInvoiceDate: text(row.release_invoice_date) || null,
      releaseInvoicePaymentStatus: text(row.release_invoice_payment_status) || null,
      transportDocumentsStatus: text(row.transport_documents_status) || null,
      electronicReleaseNo: text(row.electronic_release_no) || null,
      invoiceAmount: money(row.sc_invoice_amount ?? row.case_invoice_amount),
      invoiceCurrency: text(row.sc_invoice_currency) || text(row.case_invoice_currency) || null,
      originCountry: text(row.origin_country) || text(row.case_origin_country) || null,
      transactionCountry: text(row.transaction_country) || text(row.case_transaction_country) || null,
      inspectorNumber: text(objectValue(row.evaluation_state).evaluator_number) || null,
      currentStatus: text(row.current_status) || null,
      nextAction: next ? next.title : null,
    },
    milestones: { declared: !!declarationId, permitIssued },
    items,
  };
};

const DEFAULT_FIELDS: Record<string, boolean> = {
  company: true, date: true, document: true, bl: true, cottage: true,
  path: true, inspector: true, identifier: true, registrationOrder: true,
  warehouseReceipt: true, vessel: true, cargo: true, status: true,
  nextAction: true, amounts: false, notes: false,
  completed: true, inProgress: true, pending: true, blockers: true,
};
const CATEGORY_FIELD: Record<ShipmentReportCategory, string> = {
  done: 'completed', progress: 'inProgress', pending: 'pending', blocker: 'blockers',
};
const STATUS_LABELS: Record<ShipmentReportCategory, string> = {
  done: '✅ انجام شده',
  progress: '🔄 در حال انجام',
  pending: '⏳ در انتظار اقدام',
  blocker: '⚠️ موانع / نیازمند پیگیری',
};
const PHASE_LABELS: Record<ShipmentReportPhase, string> = {
  pre: 'قبل از اظهار',
  customs: 'تشریفات گمرکی',
  exit: 'درب خروج',
  finance: 'تسویه مالی',
};
const DEFAULT_PHASE_ORDER: ShipmentReportPhase[] = ['pre', 'customs', 'exit', 'finance'];

export const formatShipmentReport = (
  data: ShipmentReportData,
  options: ShipmentReportOptions = {},
): string => {
  const fields = { ...DEFAULT_FIELDS, ...(options.fields || {}) };
  if (options.showDate !== undefined) fields.date = options.showDate;
  if (options.showCottage !== undefined) fields.cottage = options.showCottage;
  if (options.showRoute !== undefined) fields.path = options.showRoute;
  if (options.showAmounts !== undefined) fields.amounts = options.showAmounts;
  if (options.showNotes !== undefined) fields.notes = options.showNotes;
  const selectedStatuses = options.statuses?.length
    ? new Set(options.statuses)
    : options.statusFilter && options.statusFilter !== 'all'
      ? new Set([options.statusFilter])
      : null;
  const orderedPhases = options.phases?.length ? options.phases : DEFAULT_PHASE_ORDER;
  const categorySelected = (category: ShipmentReportCategory) => (!selectedStatuses || selectedStatuses.has(category)) && fields[CATEGORY_FIELD[category]];
  const lines = ['📋 گزارش محموله'];
  if (fields.date) lines.push('📅 تاریخ گزارش: ' + data.reportDate);
  if (fields.company) lines.push('🏢 صاحب کالا: ' + (data.shipment.clientName || 'ثبت نشده'));
  if (fields.document) lines.push('🚢 محموله: ' + data.shipment.displayName);
  if (fields.bl && data.shipment.billOfLadingNo) lines.push('بارنامه: ' + data.shipment.billOfLadingNo);
  if (fields.cottage) {
    if (data.shipment.kottajNumber) lines.push('شماره کوتاژ: ' + data.shipment.kottajNumber);
    if (data.shipment.declarationDate) lines.push('تاریخ اظهار: ' + jalaliDate(data.shipment.declarationDate));
  }
  if (fields.path && data.shipment.customsPath) lines.push('مسیر گمرکی: ' + statusLabel(data.shipment.customsPath));
  if (fields.inspector && data.shipment.inspectorNumber) lines.push('ارزیاب: ' + data.shipment.inspectorNumber);
  if (fields.identifier && data.shipment.caseNumber) lines.push('شناسه پرونده: ' + data.shipment.caseNumber);
  if (fields.registrationOrder && data.shipment.registrationOrderNo) {
    lines.push('ثبت سفارش: ' + data.shipment.registrationOrderNo +
      (data.shipment.registrationOrderDate ? ' · ' + data.shipment.registrationOrderDate : ''));
  }
  if (fields.warehouseReceipt && data.shipment.warehouseReceiptNo) {
    lines.push('قبض انبار: ' + data.shipment.warehouseReceiptNo +
      (data.shipment.warehouseReceiptDate ? ' · ' + data.shipment.warehouseReceiptDate : ''));
  }
  if (fields.vessel && data.shipment.vesselType) lines.push('نوع کشتی: ' + data.shipment.vesselType);
  if (fields.cargo && data.shipment.cargoDescription) lines.push('شرح کالا: ' + data.shipment.cargoDescription);
  if (fields.amounts && data.shipment.invoiceAmount != null) lines.push('ارزش فاکتور: ' + fa(data.shipment.invoiceAmount) + (data.shipment.invoiceCurrency ? ' ' + data.shipment.invoiceCurrency : ''));
  if (fields.amounts && data.shipment.customsValueIrr != null) lines.push('ارزش گمرکی: ' + fa(data.shipment.customsValueIrr) + ' ریال');
  if (fields.amounts && data.shipment.importDutyRate != null) lines.push('نرخ حقوق ورودی: ' + fa(data.shipment.importDutyRate) + '٪');
  if (fields.amounts && data.shipment.importDutyIrr != null) lines.push('حقوق ورودی: ' + fa(data.shipment.importDutyIrr) + ' ریال');
  if (fields.amounts && data.shipment.vatIrr != null) lines.push('مالیات بر ارزش افزوده: ' + fa(data.shipment.vatIrr) + ' ریال');
  if (fields.amounts && data.shipment.totalPayableIrr != null) lines.push('جمع قابل پرداخت: ' + fa(data.shipment.totalPayableIrr) + ' ریال');
  if (fields.amounts && data.shipment.totalDutiesIrr != null) lines.push('حقوق و عوارض اظهارشده: ' + fa(data.shipment.totalDutiesIrr) + ' ریال');
  if (fields.amounts && data.shipment.finalSettlementAmountIrr != null) lines.push('مبلغ تسویه نهایی: ' + fa(data.shipment.finalSettlementAmountIrr) + ' ریال');
  if (fields.status) {
    const declaredCategory: ShipmentReportCategory = data.milestones.declared ? 'done' : 'pending';
    const permitCategory: ShipmentReportCategory = data.milestones.permitIssued ? 'done' : 'pending';
    const exitCategory: ShipmentReportCategory = data.shipment.shipPassed ? 'done' : 'pending';
    const financeCategory: ShipmentReportCategory = data.shipment.financeStatus === 'closed' ? 'done'
      : data.shipment.financeStatus === 'ready' ? 'progress' : 'pending';
    const milestones = [
      ...(orderedPhases.includes('customs') && categorySelected(declaredCategory) ? [
        data.milestones.declared ? 'اظهار شد' : 'اظهار نشده',
      ] : []),
      ...(orderedPhases.includes('customs') && categorySelected(permitCategory) ? [
        data.milestones.permitIssued ? 'پروانه شد' : 'پروانه صادر نشده',
      ] : []),
      ...(orderedPhases.includes('exit') && categorySelected(exitCategory) ? [
        data.shipment.shipPassed ? 'درب خروج انجام شد' : 'درب خروج ثبت نشده',
      ] : []),
      ...(orderedPhases.includes('finance') && categorySelected(financeCategory) ? [
        data.shipment.financeStatus === 'closed' ? 'تسویه شد'
          : data.shipment.financeStatus === 'ready' ? 'در حال تسویه' : 'تسویه نشده',
      ] : []),
    ];
    if (milestones.length) lines.push('وضعیت مراحل: ' + milestones.join(' · '));
  }
  if (fields.nextAction && data.shipment.nextAction) lines.push('اقدام بعدی: ' + data.shipment.nextAction);

  const items = data.items.filter(item => {
    if (options.items && options.items[item.key] === false) return false;
    if (selectedStatuses && !selectedStatuses.has(item.category)) return false;
    if (!fields[CATEGORY_FIELD[item.category]]) return false;
    return true;
  });
  for (const phase of orderedPhases) {
    const phaseItems = items.filter(item => item.phase === phase);
    if (!phaseItems.length) continue;
    const requestedOrder = options.order || [];
    phaseItems.sort((a, b) => {
      const ai = requestedOrder.indexOf(a.key), bi = requestedOrder.indexOf(b.key);
      if (ai < 0 && bi < 0) return 0;
      if (ai < 0) return 1;
      if (bi < 0) return -1;
      return ai - bi;
    });
    lines.push('', '【' + PHASE_LABELS[phase] + '】');
    const groupNames = [...new Set(phaseItems.map(item => item.group || 'موارد'))];
    for (const groupName of groupNames) {
      const groupItems = phaseItems.filter(item => (item.group || 'موارد') === groupName);
      if (groupNames.length > 1 && groupName !== 'موارد') lines.push(groupName + ':');
      for (const category of ['done', 'progress', 'pending', 'blocker'] as ShipmentReportCategory[]) {
        if (!fields[CATEGORY_FIELD[category]] || (selectedStatuses && !selectedStatuses.has(category))) continue;
        const categoryItems = groupItems.filter(item => item.category === category);
        if (!categoryItems.length) continue;
        lines.push(STATUS_LABELS[category]);
        for (const item of categoryItems) {
          lines.push('- ' + item.title + (item.detail ? ': ' + item.detail : ''));
          if (fields.notes && item.note) lines.push('  توضیحات: ' + item.note);
        }
      }
    }
  }
  if (!items.length) lines.push('', 'موردی برای نمایش با تنظیمات انتخاب‌شده وجود ندارد.');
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
