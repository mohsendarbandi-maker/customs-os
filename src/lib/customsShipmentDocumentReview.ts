export type CustomsReviewDocument = {
  id: string;
  source?: string | null;
  document_type?: string | null;
  document_name?: string | null;
  original_file_name?: string | null;
  file_asset_id?: string | null;
  extraction_status?: string | null;
  extraction_error?: string | null;
};

export type CustomsReviewEvidence = {
  id?: string;
  document_id?: string | null;
  document_source?: string | null;
  field_key: string;
  extracted_value?: string | null;
  confirmed_value?: string | null;
  verification_status?: string | null;
};

export type CustomsReviewDocumentCheck = {
  id: string;
  label: string;
  required: true;
  present: boolean;
  documents: CustomsReviewDocument[];
  archivedCount: number;
  needsManualVisualReview?: boolean;
  extractionStatus: 'completed' | 'processing' | 'failed' | 'not_started';
};

export type CustomsReviewValueConflict = {
  fieldKey: string;
  label: string;
  values: Array<{ value: string; documents: string[] }>;
};

const REQUIRED_DOCUMENTS = [
  { id: 'bill_of_lading', label: 'بارنامه' },
  { id: 'delivery_order', label: 'ترخیصیه' },
  { id: 'electronic_manifest', label: 'مانیفست الکترونیک' },
  { id: 'warehouse_receipt', label: 'قبض انبار (پشت و رو)', needsManualVisualReview: true },
  { id: 'proforma_invoice', label: 'پروفرما' },
  { id: 'commercial_invoice', label: 'فاکتور تجاری' },
  { id: 'registration_order', label: 'مجوز ثبت سفارش' },
  { id: 'packing_list', label: 'پکینگ لیست' },
] as const;

const FIELD_LABELS: Record<string, string> = {
  vesselType: 'نوع کشتی',
  regNumber: 'شماره ثبت سفارش',
  regDate: 'تاریخ ثبت سفارش',
  packageCount: 'تعداد',
  warehouseReceiptNo: 'شماره قبض انبار',
  warehouseReceiptDate: 'تاریخ قبض انبار',
  cargoDescription: 'شرح کالا',
  originCountry: 'کشور مبدأ',
  transactionCountry: 'کشور طرف معامله',
  deliveryTerm: 'شرایط تحویل',
  invoiceAmount: 'مبلغ فاکتور',
  invoiceCurrency: 'ارز فاکتور',
  bankBranchCode: 'کد شعبه بانک',
  bankName: 'نام بانک',
  bankBranch: 'شعبه بانک',
  lcNumber: 'شماره ابزار پرداخت / LC',
  dutyRate: 'ماخذ حقوق ورودی',
  tariffCode: 'کد تعرفه',
  netWeight: 'وزن خالص',
  grossWeight: 'وزن ناخالص',
  billOfLading: 'شماره بارنامه',
  sataCode: 'کد ساتا',
  insuranceIrr: 'مبلغ بیمه',
};

const normalizeText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .toLocaleLowerCase('fa')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeDocumentType = (value: unknown) =>
  normalizeText(value).replace(/[\s-]+/g, '_').toUpperCase();

const documentText = (document: CustomsReviewDocument) =>
  normalizeText([document.document_name, document.original_file_name].filter(Boolean).join(' '));

const matchesDocument = (document: CustomsReviewDocument, id: string) => {
  const type = normalizeDocumentType(document.document_type);
  const name = documentText(document);
  const hasType = (...values: string[]) => values.includes(type);
  const hasName = (...values: string[]) => values.some(value => name.includes(normalizeText(value)));
  const proforma = hasType('PROFORMA_INVOICE') || hasName('proforma', 'پروفرما', 'پیش فاکتور');

  switch (id) {
    case 'bill_of_lading':
      return hasType('BILL_OF_LADING') || hasName('bill of lading', 'بارنامه');
    case 'delivery_order':
      return hasType('DELIVERY_ORDER') || hasName('delivery order', 'release order', 'ترخیصیه');
    case 'electronic_manifest':
      return hasType('ELECTRONIC_MANIFEST', 'MANIFEST') || hasName('electronic manifest', 'manifest', 'مانیفست', 'بارفهرست');
    case 'warehouse_receipt':
      return hasType('WAREHOUSE_RECEIPT') || hasName('warehouse receipt', 'قبض انبار');
    case 'proforma_invoice':
      return proforma;
    case 'commercial_invoice':
      return hasType('COMMERCIAL_INVOICE') || hasName('commercial invoice', 'فاکتور تجاری') ||
        (!proforma && (hasName('invoice', 'فاکتور')));
    case 'registration_order':
      return hasType('REGISTRATION_ORDER', 'REGISTRATION_ORDER_PERMIT', 'IMPORT_LICENSE') ||
        hasName('registration order', 'ثبت سفارش', 'مجوز ثبت سفارش');
    case 'packing_list':
      return hasType('PACKING_LIST') || hasName('packing list', 'پکینگ', 'لیست عدل بندی', 'لیست عدل‌بندی');
    case 'insurance':
      return hasType('INSURANCE_POLICY') || hasName('insurance policy', 'insurance', 'بیمه نامه', 'بیمه‌نامه');
    case 'inspection':
      return hasType('INSPECTION_CERTIFICATE') || hasName('inspection certificate', 'گواهی بازرسی', 'گواهی بازرسی');
    case 'sata_document':
      return hasType('SATA_PAYMENT_DOC') || hasName('sata', 'ساتا', 'کد رهگیری بانک');
    default:
      return false;
  }
};

const extractionStatus = (documents: CustomsReviewDocument[]): CustomsReviewDocumentCheck['extractionStatus'] => {
  const statuses = documents.map(document => String(document.extraction_status || '').toLowerCase());
  if (statuses.includes('completed')) return 'completed';
  if (statuses.includes('processing')) return 'processing';
  if (statuses.length && statuses.every(status => status === 'failed')) return 'failed';
  return 'not_started';
};

const normalizeFieldValue = (value: unknown) =>
  normalizeText(value)
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[^\p{L}\p{N}]/gu, '');

export const buildCustomsShipmentDocumentReview = (input: {
  documents: CustomsReviewDocument[];
  evidence: CustomsReviewEvidence[];
  fieldConflicts?: Record<string, string[]>;
  values?: Record<string, string>;
  paymentInstrumentCode?: string | null;
}) => {
  const documents = input.documents || [];
  const evidence = input.evidence || [];
  const requiredDocuments: CustomsReviewDocumentCheck[] = REQUIRED_DOCUMENTS.map(definition => {
    const matches = documents.filter(document => matchesDocument(document, definition.id));
    return {
      id: definition.id,
      label: definition.label,
      required: true,
      present: matches.length > 0,
      documents: matches,
      archivedCount: matches.filter(document => Boolean(document.file_asset_id)).length,
      ...(definition.id === 'warehouse_receipt' ? { needsManualVisualReview: true } : {}),
      extractionStatus: extractionStatus(matches),
    };
  });

  const optionalDocuments = [
    { id: 'insurance', label: 'بیمه‌نامه (در صورت وجود)', present: documents.some(document => matchesDocument(document, 'insurance')), note: 'اگر بیمه‌نامه صادر شده باشد، سند و مبلغ بیمه باید بررسی شود؛ نبود بیمه‌نامه به‌تنهایی مانع پیش‌اظهار نیست.' },
    { id: 'inspection', label: 'گواهی بازرسی (IC)', present: documents.some(document => matchesDocument(document, 'inspection')), note: 'غیرالزامی پیش از اظهار' },
    { id: 'payment_instrument', label: 'کد ابزار پرداخت / LC', present: Boolean(String(input.values?.lcNumber || input.paymentInstrumentCode || '').trim()), note: 'غیرالزامی پیش از اظهار' },
    { id: 'sata', label: 'کد رهگیری بانک (ساتا)', present: Boolean(String(input.values?.sataCode || '').trim()) || documents.some(document => matchesDocument(document, 'sata_document')), note: 'غیرالزامی پیش از اظهار؛ پس از صدور بانک ثبت شود' },
  ];

  const latestEvidenceByFieldAndDocument = new Map<string, CustomsReviewEvidence>();
  for (const item of evidence) {
    if (!item.document_id || item.verification_status === 'no_source') continue;
    const value = item.verification_status === 'confirmed' || item.verification_status === 'edited'
      ? item.confirmed_value || item.extracted_value
      : item.extracted_value;
    if (!String(value || '').trim()) continue;
    const key = String(item.field_key) + '::' + String(item.document_source || '') + '::' + String(item.document_id);
    latestEvidenceByFieldAndDocument.set(key, { ...item, extracted_value: String(value) });
  }

  const evidenceByField = new Map<string, CustomsReviewEvidence[]>();
  for (const item of latestEvidenceByFieldAndDocument.values()) {
    evidenceByField.set(item.field_key, [...(evidenceByField.get(item.field_key) || []), item]);
  }

  const crossDocumentConflicts: CustomsReviewValueConflict[] = [];
  for (const [fieldKey, items] of evidenceByField) {
    const byValue = new Map<string, { value: string; documents: string[] }>();
    for (const item of items) {
      const value = String(item.extracted_value || '').trim();
      const normalized = normalizeFieldValue(value);
      if (!normalized) continue;
      const document = documents.find(candidate =>
        candidate.id === item.document_id &&
        (!item.document_source || candidate.source === item.document_source)
      );
      const documentName = document?.document_name || document?.original_file_name || 'سند بدون نام';
      const existing = byValue.get(normalized);
      if (existing) existing.documents.push(documentName);
      else byValue.set(normalized, { value, documents: [documentName] });
    }
    const sourceDocuments = new Set(items.map(item => String(item.document_source || '') + '::' + String(item.document_id || '')));
    if (byValue.size > 1 && sourceDocuments.size > 1) {
      crossDocumentConflicts.push({
        fieldKey,
        label: FIELD_LABELS[fieldKey] || fieldKey,
        values: [...byValue.values()],
      });
    }
  }

  const extractionConflicts = Object.entries(input.fieldConflicts || {})
    .filter(([, values]) => Array.isArray(values) && values.length > 1)
    .map(([fieldKey, values]) => ({
      fieldKey,
      label: FIELD_LABELS[fieldKey] || fieldKey,
      values: [...new Set(values.map(value => String(value).trim()).filter(Boolean))],
    }));

  const evidenceCounts = evidence.reduce((counts, item) => {
    if (item.verification_status === 'pending') counts.pending += 1;
    else if (item.verification_status === 'confirmed' || item.verification_status === 'edited') counts.reviewed += 1;
    else if (item.verification_status === 'no_source') counts.withoutSource += 1;
    return counts;
  }, { pending: 0, reviewed: 0, withoutSource: 0 });

  return {
    requiredDocuments,
    optionalDocuments,
    receivedRequiredCount: requiredDocuments.filter(item => item.present).length,
    totalRequiredCount: requiredDocuments.length,
    archivedRequiredCount: requiredDocuments.filter(item => item.present && item.archivedCount > 0).length,
    crossDocumentConflicts,
    extractionConflicts,
    evidenceCounts,
  };
};
