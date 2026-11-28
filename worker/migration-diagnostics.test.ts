import { describe, expect, it } from 'vitest';
import { evaluateMigrationTableCount, isProductionTrafficHost } from './migration-diagnostics';

describe('isProductionTrafficHost', () => {
  it('recognizes the exact production application hostnames', () => {
    expect(isProductionTrafficHost('darbandicommercial.ir')).toBe(true);
    expect(isProductionTrafficHost('mobile.darbandicommercial.ir')).toBe(true);
  });

  it('normalizes hostname casing and surrounding whitespace', () => {
    expect(isProductionTrafficHost(' DARbandiCommercial.IR ')).toBe(true);
  });

  it('does not classify staging or unrelated hosts as production', () => {
    expect(isProductionTrafficHost('customs-os-migration-staging.mohsen-darbandi.workers.dev')).toBe(false);
    expect(isProductionTrafficHost('darbandicommercial.ir.example.com')).toBe(false);
    expect(isProductionTrafficHost('example.com')).toBe(false);
  });
});

describe('migration-seeded reference rows and source parity', () => {
  it('excludes the two explicitly restored customs-office reference rows from imported-source parity', () => {
    expect(evaluateMigrationTableCount(0, 2, 2, 2)).toEqual({
      sourceRows: 0,
      delta: 0,
      seededRowsVerified: true,
      mismatch: false,
    });
  });

  it('still detects extra source rows and missing seeded reference rows', () => {
    expect(evaluateMigrationTableCount(0, 3, 2, 2).mismatch).toBe(true);
    expect(evaluateMigrationTableCount(0, 1, 1, 2).mismatch).toBe(true);
  });
});
