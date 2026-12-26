import { normalizeDigits, toGregorian } from './jalali';

export type DeclarationSmartPaste = {
  shipmentLabel: string;
  packageCount: string;
  packageUnit: string;
  kottajNumber: string;
  jalaliDate: string;
  customsPath: 'green' | 'yellow' | 'red' | '';
  evaluatorNumber: string;
  paymentReference: string;
  totalDutiesIrr: string;
};

const empty = (): DeclarationSmartPaste => ({
  shipmentLabel: '', packageCount: '', packageUnit: '', kottajNumber: '',
  jalaliDate: '', customsPath: '', evaluatorNumber: '', paymentReference: '', totalDutiesIrr: '',
});

const afterLabel = (lines: string[], label: RegExp): string => {
  for (const line of lines) {
    const match = line.match(label);
    if (!match) continue;
    const value = line.slice(match[0].length).replace(/^\s*[:：=\-–—]?\s*/, '').trim();
    if (value) return value;
  }
  return '';
};

const digitsOnly = (value: string): string => normalizeDigits(value).replace(/[^0-9]/g, '');

export const parseDeclarationSmartPaste = (source: string): DeclarationSmartPaste => {
  const result = empty();
  // Preserve line breaks: normalizeFaText intentionally collapses all whitespace,
  // which would merge every pasted field into one line.
  const normalized = normalizeDigits(String(source || '')).normalize('NFKC')
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200d]+/g, '‌');
  const lines = normalized.split(/\r?\n/).map(line => line.replace(/[^\S\r\n]+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return result;

  const first = lines[0];
  const packageMatch = first.match(/([0-9][0-9,٬]*)\s*(رول|rolls?|عدد|کیسه|تن|بسته|کارتن|پالت|ورق)\s*$/i);
  if (packageMatch && packageMatch.index !== undefined) {
    result.packageCount = digitsOnly(packageMatch[1].replace(/[,٬]/g, ''));
    result.packageUnit = packageMatch[2];
    result.shipmentLabel = first.slice(0, packageMatch.index).replace(/[\s\-–—]+$/, '').trim();
  } else {
    result.shipmentLabel = first.replace(/[\s\-–—]+$/, '').trim();
  }

  result.kottajNumber = afterLabel(lines, /^(?:شماره\s*)?(?:کوتاژ|پروانه|اظهار)\s*(?:شماره)?\s*/i)
    || afterLabel(lines, /^(?:kottaj(?:\s*(?:no|number))?|declaration\s*(?:no|number))\s*/i);
  result.kottajNumber = result.kottajNumber.replace(/[\s,٬]/g, '');

  const dateRaw = afterLabel(lines, /^(?:تاریخ\s*)?(?:کوتاژ|اظهار)\s*(?:تاریخ)?\s*/i)
    || afterLabel(lines, /^(?:تاریخ\s*کوتاژ|تاریخ\s*اظهار|declaration\s*date)\s*/i);
  const dateMatch = dateRaw.match(/([0-9]{4})\s*[\/.–-]\s*([0-9]{1,2})\s*[\/.–-]\s*([0-9]{1,2})/);
  if (dateMatch) {
    const year = Number(dateMatch[1]), month = Number(dateMatch[2]), day = Number(dateMatch[3]);
    try {
      toGregorian(year, month, day);
      result.jalaliDate = year + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0');
    } catch { /* Invalid dates are not applied to the form. */ }
  }

  const routeLine = lines.find(line => /رنگ\s*مسیر|مسیر\s*گمرکی|customs\s*path/i.test(line)) || '';
  if (routeLine) {
    if (/\bRED\b|قرمز/i.test(routeLine)) result.customsPath = 'red';
    else if (/\bGREEN\b|سبز/i.test(routeLine)) result.customsPath = 'green';
    else if (/\bYELLOW\b|زرد/i.test(routeLine)) result.customsPath = 'yellow';
  }

  const evaluatorMatch = normalized.match(/(?:ارزیاب|evaluator)\s*[:：]?\s*([0-9]{1,20})/i);
  if (evaluatorMatch) result.evaluatorNumber = digitsOnly(evaluatorMatch[1]);

  for (const line of lines) {
    const separator = line.search(/[:：]/);
    if (separator < 0) continue;
    const label = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (!value) continue;
    if (/^(?:شناسه|شناسه\s*پرداخت|payment\s*(?:id|reference))$/i.test(label)) {
      result.paymentReference = value.replace(/[\s,٬]/g, '');
    } else if (/^مبلغ(?:\s*(?:گمرکی|کل|پرداختی))?$|^amount$/i.test(label)) {
      const amount = digitsOnly(value.replace(/[,٬\s]/g, ''));
      if (amount) result.totalDutiesIrr = amount;
    }
  }

  // Also accept labels where the separator is omitted.
  if (!result.paymentReference) {
    const match = normalized.match(/(?:^|\n)\s*(?:شناسه\s*پرداخت|شناسه|payment\s*(?:id|reference))\s+([0-9]{3,})/i);
    if (match) result.paymentReference = digitsOnly(match[1]);
  }
  if (!result.totalDutiesIrr) {
    const match = normalized.match(/(?:^|\n)\s*(?:مبلغ(?:\s*(?:گمرکی|کل|پرداختی))?|amount)\s+([0-9][0-9,٬]*)/i);
    if (match) result.totalDutiesIrr = digitsOnly(match[1]);
  }

  return result;
};
