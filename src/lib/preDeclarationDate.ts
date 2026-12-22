import { toGregorian } from './jalali';

export type PreDeclarationDateResult = {
  value: string;
  raw: string;
  valid: boolean;
};

const normalizeDigits = (value: string) =>
  value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const format = (year: number, month: number, day: number) =>
  String(year) + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0');

const validGregorian = (year: number, month: number, day: number) => {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
};

const gregorianToJalali = (year: number, month: number, day: number) => {
  if (!validGregorian(year, month, day)) return '';
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
    timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(date);
  const get = (kind: string) => Number(parts.find(part => part.type === kind)?.value || 0);
  const jy = get('year'), jm = get('month'), jd = get('day');
  return jy && jm && jd ? format(jy, jm, jd) : '';
};

export function normalizePreDeclarationDate(input: unknown): PreDeclarationDateResult {
  const raw = String(input ?? '').trim();
  const value = normalizeDigits(raw).replace(/\u200e|\u200f/g, '').trim();
  if (!value) return { value: '', raw, valid: true };

  // ISO Gregorian: 2026-07-31 or an ISO timestamp.
  const iso = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[Tt\s])/);
  if (iso && Number(iso[1]) >= 1700) {
    const converted = gregorianToJalali(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return { value: converted, raw, valid: Boolean(converted) };
  }

  // Gregorian year-first dates with slash or dot separators: 2026/07/31.
  const yearFirst = value.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/);
  if (yearFirst && Number(yearFirst[1]) >= 1700) {
    const converted = gregorianToJalali(Number(yearFirst[1]), Number(yearFirst[2]), Number(yearFirst[3]));
    return { value: converted, raw, valid: Boolean(converted) };
  }

  // Dotted, slashed or hyphenated Gregorian day-first dates: 31.07.2026 / 31/07/2026.
  const dayFirst = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dayFirst) {
    const converted = gregorianToJalali(Number(dayFirst[3]), Number(dayFirst[2]), Number(dayFirst[1]));
    return { value: converted, raw, valid: Boolean(converted) };
  }

  // Jalali dates are accepted only after validating their actual calendar day.
  const jalali = value.match(/^(\d{3,4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (jalali) {
    const year = Number(jalali[1]), month = Number(jalali[2]), day = Number(jalali[3]);
    try {
      toGregorian(year, month, day);
      return { value: format(year, month, day), raw, valid: true };
    } catch {
      return { value: '', raw, valid: false };
    }
  }

  return { value: '', raw, valid: false };
}
