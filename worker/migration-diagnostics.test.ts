import { describe, expect, it } from 'vitest';
import { calculateImportedTableRowParity, isProductionTrafficHost } from './migration-diagnostics';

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

describe('calculateImportedTableRowParity', () => {
  it('reports an exact imported baseline without rows beyond the imported baseline', () => {
    expect(calculateImportedTableRowParity({
      expectedRows: 18,
      importedRows: 18,
      actualRows: 18,
      referenceRowsExcluded: 0,
    })).toEqual({
      rowsBeyondImportedBaseline: 0,
      parityRows: 18,
      delta: 0,
      importCountMatches: true,
    });
  });

  it('preserves and separately reports D1 rows added beyond the recorded import count', () => {
    expect(calculateImportedTableRowParity({
      expectedRows: 18,
      importedRows: 18,
      actualRows: 19,
      referenceRowsExcluded: 0,
    })).toEqual({
      rowsBeyondImportedBaseline: 1,
      parityRows: 18,
      delta: 0,
      importCountMatches: true,
    });
  });

  it('does not let a later D1 row mask a missing imported row', () => {
    expect(calculateImportedTableRowParity({
      expectedRows: 18,
      importedRows: 17,
      actualRows: 18,
      referenceRowsExcluded: 0,
    })).toEqual({
      rowsBeyondImportedBaseline: 1,
      parityRows: 17,
      delta: -1,
      importCountMatches: false,
    });
  });

  it('excludes verified reference rows before separating rows beyond the imported baseline', () => {
    expect(calculateImportedTableRowParity({
      expectedRows: 18,
      importedRows: 18,
      actualRows: 21,
      referenceRowsExcluded: 2,
    })).toEqual({
      rowsBeyondImportedBaseline: 1,
      parityRows: 18,
      delta: 0,
      importCountMatches: true,
    });
  });
});
