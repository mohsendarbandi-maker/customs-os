const normalizeDigits = (value: string): string =>
  value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const formatJalali = (year: number, month: number, day: number): string =>
  year >= 1200 && year <= 1600 && month >= 1 && month <= 12 && day >= 1 && day <= 31
    ? String(year) + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0')
    : '';

export const registrationOrderDateToJalali = (value: unknown): string => {
  const raw = normalizeDigits(String(value ?? '').trim());
  if (!raw) return '';

  // ISO dates are checked first so a Gregorian year such as 2025 is never
  // mistaken for a legacy Jalali date merely because both use hyphens.
  const gregorian = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (gregorian) {
    const year = Number(gregorian[1]);
    const month = Number(gregorian[2]);
    const day = Number(gregorian[3]);

    // Legacy D1 records may contain Jalali dates with hyphen separators.
    if (year >= 1200 && year <= 1600) return formatJalali(year, month, day);

    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      !Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) return '';

    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(date);
    const get = (kind: string) => Number(parts.find(part => part.type === kind)?.value || 0);
    return formatJalali(get('year'), get('month'), get('day'));
  }

  const jalali = raw.match(/^(\d{3,4})[\/.](\d{1,2})[\/.](\d{1,2})$/);
  if (!jalali) return '';
  return formatJalali(Number(jalali[1]), Number(jalali[2]), Number(jalali[3]));
};

/** The linked D1 registration order is authoritative over a stale browser draft. */
export const resolveRegistrationOrderDate = (serverDate: unknown, fallbackDate: unknown = ''): string =>
  registrationOrderDateToJalali(serverDate) || registrationOrderDateToJalali(fallbackDate);
