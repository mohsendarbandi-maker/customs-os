export const PDF_DOCUMENT_WORKFLOW_V2_ENABLED = import.meta.env.VITE_PDF_DOCUMENT_WORKFLOW_V2 === 'true';

export const PDF_RECOGNITION_FIELD_OPTIONS: Array<[string, string]> = [
  ['warehouseReceiptNo', 'شماره قبض انبار'], ['warehouseReceiptDate', 'تاریخ قبض انبار'],
  ['packageCount', 'تعداد بسته / کالا'], ['cargoDescription', 'شرح کالا'],
  ['originCountry', 'کشور مبدأ'], ['transactionCountry', 'کشور طرف معامله'],
  ['deliveryTerm', 'شرایط تحویل'], ['invoiceAmount', 'مبلغ فاکتور'],
  ['invoiceCurrency', 'ارز فاکتور'], ['bankBranchCode', 'کد شعبه بانک'],
  ['bankName', 'نام بانک'], ['bankBranch', 'شعبه بانک'], ['lcNumber', 'شماره اعتبار اسنادی'],
  ['dutyRate', 'ماخذ حقوق ورودی'], ['tariffCode', 'کد تعرفه'],
  ['netWeight', 'وزن خالص'], ['grossWeight', 'وزن ناخالص'], ['billOfLading', 'شماره بارنامه'],
  ['sataCode', 'کد ساتا'], ['insuranceIrr', 'مبلغ بیمه'], ['vesselType', 'نوع کشتی'],
  ['regNumber', 'شماره ثبت سفارش'], ['regDate', 'تاریخ ثبت سفارش'],
];

export const PDF_RECOGNITION_DOCUMENT_TYPES: Array<[string, string]> = [
  ['BILL_OF_LADING', 'بارنامه'], ['WAREHOUSE_RECEIPT', 'قبض انبار'],
  ['PROFORMA_INVOICE', 'پروفرما'], ['COMMERCIAL_INVOICE', 'فاکتور تجاری'],
  ['PACKING_LIST', 'پکینگ لیست'], ['DELIVERY_ORDER', 'ترخیصیه'],
  ['IMPORT_LICENSE', 'مجوز ثبت سفارش'], ['CERTIFICATE_OF_ORIGIN', 'گواهی مبدأ'],
  ['INSPECTION_CERTIFICATE', 'گواهی بازرسی'], ['INSURANCE_POLICY', 'بیمه‌نامه'],
  ['CUSTOMS_DECLARATION_PRINT', 'اظهارنامه گمرکی'],
];
