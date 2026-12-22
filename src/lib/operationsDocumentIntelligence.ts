export const OPERATIONS_DOCUMENT_INTELLIGENCE_ENABLED =
  import.meta.env.VITE_OPERATIONS_DOCUMENT_INTELLIGENCE_V2 === 'true';

export const OPERATIONS_DOCUMENT_FIELDS = {
  shipment: [
    ['ownerName', 'نام صاحب کالا'], ['shippingLine', 'شرکت کشتیرانی'], ['billOfLading', 'شماره بارنامه'],
    ['billOfLadingYear', 'سال بارنامه'], ['voyageNo', 'شماره سفر'], ['vesselName', 'نام کشتی'],
    ['imo', 'شماره IMO'], ['flag', 'پرچم'], ['originPort', 'بندر مبدأ'], ['destinationPort', 'بندر مقصد'],
    ['count', 'تعداد / مقدار'], ['unit', 'واحد'], ['net', 'وزن خالص'], ['gross', 'وزن ناخالص'],
  ] as const,
  preDeclaration: [
    ['vesselType', 'نوع کشتی'], ['regNumber', 'شماره ثبت سفارش'], ['regDate', 'تاریخ ثبت سفارش'],
    ['packageCount', 'تعداد بسته'], ['warehouseReceiptNo', 'شماره قبض انبار'], ['warehouseReceiptDate', 'تاریخ قبض انبار'],
    ['cargoDescription', 'شرح کالا'], ['originCountry', 'کشور مبدأ'], ['transactionCountry', 'کشور طرف معامله'],
    ['deliveryTerm', 'شرایط تحویل'], ['invoiceAmount', 'مبلغ فاکتور'], ['invoiceCurrency', 'ارز'],
    ['bankBranchCode', 'کد شعبه بانک'], ['bankName', 'نام بانک'], ['bankBranch', 'شعبه بانک'],
    ['lcNumber', 'شماره اعتبار اسنادی'], ['dutyRate', 'ماخذ حقوق ورودی'], ['tariffCode', 'کد تعرفه'],
    ['netWeight', 'وزن خالص'], ['grossWeight', 'وزن ناخالص'], ['billOfLading', 'شماره بارنامه'],
    ['sataCode', 'کد ساتا'], ['insuranceIrr', 'مبلغ بیمه (ریال)'],
  ] as const,
} as const;

export type DocumentExtractionStage = keyof typeof OPERATIONS_DOCUMENT_FIELDS;
export type DocumentExtractionFieldKey = (typeof OPERATIONS_DOCUMENT_FIELDS)[DocumentExtractionStage][number][0];

export const shipmentDocumentTypeLabels: Record<string, string> = {
  OTHER: 'سایر اسناد',
  BILL_OF_LADING: 'بارنامه',
  PROFORMA_INVOICE: 'پروفرما',
  COMMERCIAL_INVOICE: 'فاکتور تجاری',
  PACKING_LIST: 'پکینگ لیست',
  DELIVERY_ORDER: 'ترخیصیه',
  WAREHOUSE_RECEIPT: 'قبض انبار',
  IMPORT_LICENSE: 'مجوز ثبت سفارش',
  CERTIFICATE_OF_ORIGIN: 'گواهی مبدأ',
  INSPECTION_CERTIFICATE: 'گواهی بازرسی',
  INSURANCE_POLICY: 'بیمه‌نامه',
  SATA_PAYMENT_DOC: 'مدرک ساتا',
  TECHNICAL_SPEC_CATALOG: 'کاتالوگ فنی',
  POWER_OF_ATTORNEY: 'وکالت‌نامه',
  CUSTOMS_DECLARATION_PRINT: 'اظهارنامه گمرکی',
};

export const DOCUMENT_TYPE_OPTIONS = Object.entries(shipmentDocumentTypeLabels).map(([value, label]) => ({ value, label }));

export const buildShipmentDocumentDisplayName = (
  documentType: string,
  originalName: string,
  identifiers: Record<string, string> = {},
) => {
  const extension = originalName.match(/\.[^.]+$/)?.[0] || '';
  const base = originalName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const label = shipmentDocumentTypeLabels[documentType] || shipmentDocumentTypeLabels.OTHER;
  const reference = (documentType === 'BILL_OF_LADING'
    ? identifiers.billOfLading
    : documentType === 'WAREHOUSE_RECEIPT'
      ? identifiers.warehouseReceiptNo
      : documentType === 'PROFORMA_INVOICE' || documentType === 'COMMERCIAL_INVOICE'
        ? identifiers.invoiceNumber
        : identifiers.documentNumber) || '';
  const unique = [reference.trim(), identifiers.ownerName?.trim(), identifiers.vesselName?.trim()].filter(Boolean).join(' - ');
  const stem = [label, unique || base].filter(Boolean).join(' - ');
  const result = stem.slice(0, 170 - extension.length) + extension;
  return result || label;
};

export const getDocumentExtractionProfile = (
  samples: Array<{ document_type: string; features?: { extractionProfile?: unknown } }>,
  documentType: string,
  stage: DocumentExtractionStage,
) => {
  const profiles = samples
    .filter(sample => sample.document_type === documentType)
    .map(sample => sample.features?.extractionProfile)
    .filter((profile) => profile && typeof profile === 'object' &&
      (profile as Record<string, unknown>).stage === stage) as Array<Record<string, unknown>>;
  if (!profiles.length) return undefined;
  return {
    stage,
    fields: [...new Set(profiles.flatMap(profile => Array.isArray(profile.fields)
      ? profile.fields.filter((field): field is string => typeof field === 'string')
      : []))],
    instructions: [...new Set(profiles.map(profile => String(profile.instructions || '').trim()).filter(Boolean))].join(' | ').slice(0, 2400),
  };
};
