import { describe, expect, it } from 'vitest';
import { normalizePreDeclarationDate } from './preDeclarationDate';

describe('pre-declaration date normalization', () => {
  it('converts Gregorian dd.mm.yyyy to the correct Jalali date', () => {
    expect(normalizePreDeclarationDate('31.07.2026')).toEqual({
      value: '1405/05/09', raw: '31.07.2026', valid: true,
    });
  });

  it('converts ISO Gregorian dates without shifting the calendar day', () => {
    expect(normalizePreDeclarationDate('2026-07-31').value).toBe('1405/05/09');
    expect(normalizePreDeclarationDate('2026/07/31').value).toBe('1405/05/09');
    expect(normalizePreDeclarationDate('31-07-2026').value).toBe('1405/05/09');
    expect(normalizePreDeclarationDate('2026-07-31T00:00:00.000Z').value).toBe('1405/05/09');
  });

  it('accepts valid Jalali dates and normalizes Persian and Arabic digits', () => {
    expect(normalizePreDeclarationDate('۱۴۰۵/۰۵/۰۹').value).toBe('1405/05/09');
    expect(normalizePreDeclarationDate('١٤٠٥-٠٥-٠٩').value).toBe('1405/05/09');
  });

  it('rejects invalid Gregorian and Jalali dates without inventing a replacement', () => {
    expect(normalizePreDeclarationDate('31.02.2026')).toEqual({
      value: '', raw: '31.02.2026', valid: false,
    });
    expect(normalizePreDeclarationDate('1405/13/01').valid).toBe(false);
    expect(normalizePreDeclarationDate('not a date').value).toBe('');
  });

  it('keeps an empty source empty', () => {
    expect(normalizePreDeclarationDate('')).toEqual({ value: '', raw: '', valid: true });
  });
});
