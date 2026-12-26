export type CustomsPreDeclarationField = { key: string; label: string; optional?: boolean };
export const CUSTOMS_PRE_DECLARATION_FIELDS: CustomsPreDeclarationField[] = [
  { key: 'vesselType', label: 'نوع کشتی' },
  { key: 'regNumber', label: 'شماره ثبت سفارش' },
  { key: 'regDate', label: 'تاریخ ثبت سفارش' },
  { key: 'packageCount', label: 'تعداد' },
  { key: 'warehouseReceiptNo', label: 'شماره قبض انبار' },
  { key: 'warehouseReceiptDate', label: 'تاریخ قبض انبار' },
  { key: 'cargoDescription', label: 'شرح کالا' },
  { key: 'originCountry', label: 'کشور مبدأ' },
  { key: 'transactionCountry', label: 'کشور طرف معامله' },
  { key: 'deliveryTerm', label: 'شرایط تحویل' },
  { key: 'invoiceAmount', label: 'مبلغ کل فاکتور' },
  { key: 'invoiceCurrency', label: 'ارز' },
  { key: 'bankBranchCode', label: 'کد شعبه بانک' },
  { key: 'bankName', label: 'نام بانک' },
  { key: 'bankBranch', label: 'شعبه بانک' },
  { key: 'lcNumber', label: 'شماره ابزار پرداخت / اعتبار اسنادی', optional: true },
  { key: 'dutyRate', label: 'ماخذ حقوق ورودی' },
  { key: 'tariffCode', label: 'کد تعرفه کالا' },
  { key: 'netWeight', label: 'وزن خالص' },
  { key: 'grossWeight', label: 'وزن ناخالص' },
  { key: 'billOfLading', label: 'شماره بارنامه' },
  { key: 'sataCode', label: 'کد ساتا', optional: true },
  { key: 'insuranceIrr', label: 'مبلغ بیمه', optional: true },
];

export type CustomsPreDeclarationComparison = {
  key: string;
  label: string;
  stage2Value: string;
  customsValue: string;
  status: 'match' | 'mismatch' | 'missing_stage2' | 'missing_customs' | 'optional_empty';
};

const normalizeDigits = (value: string) =>
  value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const NUMERIC_REVIEW_FIELDS = new Set(['packageCount','invoiceAmount','dutyRate','netWeight','grossWeight','insuranceIrr']);

export const normalizeCustomsComparisonValue = (value: unknown, key?: string) => {
  const raw=normalizeDigits(String(value ?? '').normalize('NFKC'));
  if(key&&NUMERIC_REVIEW_FIELDS.has(key)){
    const match=raw.replace(/[٬,،\s]/g,'').match(/-?\d+(?:\.\d+)?/);
    if(match){const number=Number(match[0]);if(Number.isFinite(number))return String(number);}
  }
  return raw.replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[\u200c\u200e\u200f]/g, '')
    .toLocaleLowerCase('fa')
    .replace(/[\s,٬،:：؛;._/\\()\-–—]+/g, '')
    .trim();
};

export const compareCustomsPreDeclaration = (
  stage2Values: Record<string, unknown>,
  customsValues: Record<string, unknown>,
): CustomsPreDeclarationComparison[] =>
  CUSTOMS_PRE_DECLARATION_FIELDS.map(field => {
    const stage2Value = String(stage2Values[field.key] ?? '').trim();
    const customsValue = String(customsValues[field.key] ?? '').trim();
    let status: CustomsPreDeclarationComparison['status'];
    if (!stage2Value && !customsValue && field.optional) status = 'optional_empty';
    else if (!stage2Value) status = 'missing_stage2';
    else if (!customsValue) status = 'missing_customs';
    else status = normalizeCustomsComparisonValue(stage2Value,field.key) === normalizeCustomsComparisonValue(customsValue,field.key)
      ? 'match' : 'mismatch';
    return { key: field.key, label: field.label, stage2Value, customsValue, status };
  });

export const customsPreDeclarationCanApprove = (rows: CustomsPreDeclarationComparison[]) =>
  rows.length === CUSTOMS_PRE_DECLARATION_FIELDS.length &&
  rows.every(row => row.status === 'match' || row.status === 'optional_empty');
