import { describe, expect, it } from 'vitest';
import { normalizePreDeclarationDate } from '../lib/preDeclarationDate';

describe('pre-declaration Jalali date conversion', () => {
  it('converts Gregorian dd.mm.yyyy from AI', () => {
    expect(normalizePreDeclarationDate('31.07.2026').value).toBe('1405/05/09');
  });

  it('converts Gregorian ISO dates and timestamps', () => {
    expect(normalizePreDeclarationDate('2026-07-31').value).toBe('1405/05/09');
    expect(normalizePreDeclarationDate('2026-07-31T00:00:00.000Z').value).toBe('1405/05/09');
  });

  it('keeps already-Jalali dates unchanged after validation', () => {
    expect(normalizePreDeclarationDate('۱۴۰۵/۰۵/۰۹').value).toBe('1405/05/09');
  });

  it('leaves invalid dates empty and preserves the raw value for a warning', () => {
    expect(normalizePreDeclarationDate('31.02.2026')).toEqual({
      value: '', raw: '31.02.2026', valid: false,
    });
  });
});
