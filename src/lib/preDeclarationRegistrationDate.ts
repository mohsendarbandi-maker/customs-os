const normalizeDigits = (value: string): string =>
  value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

export const registrationOrderDateToJalali = (value: unknown): string => {
  const raw = normalizeDigits(String(value ?? '').trim());
  if (!raw) return '';

  // Parse Gregorian ISO dates first: their hyphens otherwise resemble the
  // separators accepted by legacy Jalali values.
  const gregorian = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
  if (gregorian) {
    const year = Number(gregorian[1]);
    const month = Number(gregorian[2]);
    const day = Number(gregorian[3]);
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
    return String(get('year')) + '/' + String(get('month')).padStart(2, '0') + '/' + String(get('day')).padStart(2, '0');
  }

  const jalali = raw.match(/^(\d{3,4})[\/.](\d{1,2})[\/.](\d{1,2})$|^(\d{3,4})-(\d{1,2})-(\d{1,2})$/);
  if (!jalali) return '';
  const year = Number(jalali[1] || jalali[4]);
  const month = Number(jalali[2] || jalali[5]);
  const day = Number(jalali[3] || jalali[6]);
  return year >= 1200 && year <= 1600 && month >= 1 && month <= 12 && day >= 1 && day <= 31
    ? String(year) + '/' + String(month).padStart(2, '0') + '/' + String(day).padStart(2, '0')
    : '';
};

/** The linked D1 registration order is authoritative over a stale browser draft. */
export const resolveRegistrationOrderDate = (serverDate: unknown, fallbackDate: unknown = ''): string =>
  registrationOrderDateToJalali(serverDate) || registrationOrderDateToJalali(fallbackDate);
