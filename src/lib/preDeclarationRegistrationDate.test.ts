import { describe, expect, it } from 'vitest';
import {
  registrationOrderDateToJalali,
  resolveRegistrationOrderDate,
} from './preDeclarationRegistrationDate';

describe('registration order date restoration', () => {
  it('converts an ISO date from D1 to the Jalali calendar', () => {
    expect(registrationOrderDateToJalali('2025-03-21')).toBe('1404/01/01');
  });

  it('accepts ISO timestamps without shifting their calendar date', () => {
    expect(registrationOrderDateToJalali('2025-03-21T00:00:00.000Z')).toBe('1404/01/01');
  });

  it('normalizes Persian and Arabic digits in legacy Jalali values', () => {
    expect(registrationOrderDateToJalali('۱۴۰۴/۰۱/۰۲')).toBe('1404/01/02');
    expect(registrationOrderDateToJalali('١٤٠٤/٠١/٠٢')).toBe('1404/01/02');
    expect(registrationOrderDateToJalali('1404-01-02')).toBe('1404/01/02');
  });

  it('prefers the D1 registration order date over an older local draft', () => {
    expect(resolveRegistrationOrderDate('2025-03-21', '1404/05/10')).toBe('1404/01/01');
  });

  it('falls back to a saved or draft date only when D1 has no date', () => {
    expect(resolveRegistrationOrderDate(null, '۱۴۰۴/۰۱/۰۲')).toBe('1404/01/02');
    expect(resolveRegistrationOrderDate('', '')).toBe('');
  });

  it('rejects invalid calendar dates', () => {
    expect(registrationOrderDateToJalali('2025-02-30')).toBe('');
    expect(registrationOrderDateToJalali('1404/13/01')).toBe('');
  });
});
