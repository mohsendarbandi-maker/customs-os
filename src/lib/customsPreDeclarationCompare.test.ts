import { describe, expect, it } from 'vitest';
import { compareCustomsPreDeclaration, customsPreDeclarationCanApprove, CUSTOMS_PRE_DECLARATION_FIELDS } from './customsPreDeclarationCompare';

describe('customs pre-declaration comparison', () => {
  it('normalizes Persian and Arabic digits and common separators', () => {
    const rows = compareCustomsPreDeclaration(
      { regNumber: '۱۲۳-۴۵۶' },
      { regNumber: '123 456' },
    );
    expect(rows.find(row => row.key === 'regNumber')?.status).toBe('match');
  });

  it('does not silently approve missing mandatory values', () => {
    const rows = compareCustomsPreDeclaration({}, {});
    expect(customsPreDeclarationCanApprove(rows)).toBe(false);
  });

  it('allows optional fields to be empty on both sides only', () => {
    const rows = compareCustomsPreDeclaration({}, {});
    expect(rows.find(row => row.key === 'sataCode')?.status).toBe('optional_empty');
    expect(rows.find(row => row.key === 'regNumber')?.status).toBe('missing_stage2');
  });

  it('blocks approval on any mismatch or missing customs value', () => {
    const stage2 = Object.fromEntries(CUSTOMS_PRE_DECLARATION_FIELDS.map(field => [field.key, 'x']));
    const customs = { ...stage2, tariffCode: 'different' };
    expect(customsPreDeclarationCanApprove(compareCustomsPreDeclaration(stage2, customs))).toBe(false);
    delete (customs as Record<string, string>).tariffCode;
    expect(customsPreDeclarationCanApprove(compareCustomsPreDeclaration(stage2, customs))).toBe(false);
  });
});
