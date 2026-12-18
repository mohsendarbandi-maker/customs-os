export interface MigrationParityDiagnostics {
  missingRequiredTargets: number;
  failedCounts: number;
  mismatchedTables: number;
}

export const isMigrationParityHealthy = ({
  missingRequiredTargets,
  failedCounts,
  mismatchedTables,
}: MigrationParityDiagnostics): boolean =>
  missingRequiredTargets === 0 && failedCounts === 0 && mismatchedTables === 0;

export interface MigrationIntegrityDiagnostics {
  failedChecks: number;
  orphanTotal: number;
  customsOfficeReferenceQueryFailed: boolean;
  orphanCustomsOfficeReferenceCount: number;
}

export const isMigrationIntegrityHealthy = ({
  failedChecks,
  orphanTotal,
  customsOfficeReferenceQueryFailed,
  orphanCustomsOfficeReferenceCount,
}: MigrationIntegrityDiagnostics): boolean =>
  failedChecks === 0 &&
  orphanTotal === 0 &&
  !customsOfficeReferenceQueryFailed &&
  orphanCustomsOfficeReferenceCount === 0;


const PRODUCTION_TRAFFIC_HOSTS = new Set([
  'darbandicommercial.ir',
  'mobile.darbandicommercial.ir',
]);

/** Detects whether this request was served on a production application hostname. */
export const isProductionTrafficHost = (hostname: string): boolean =>
  PRODUCTION_TRAFFIC_HOSTS.has(hostname.trim().toLowerCase());

export interface ImportedTableRowParityInput {
  expectedRows: number;
  importedRows: number;
  actualRows: number;
  referenceRowsExcluded: number;
}

export interface ImportedTableRowParityResult {
  postImportRows: number;
  parityRows: number;
  delta: number;
  importCountMatches: boolean;
}

/**
 * Separates rows added to D1 after the initial import from the imported
 * baseline. This preserves post-import business writes and prevents them
 * from being misreported as missing/duplicated source-import rows.
 *
 * The import counter must still equal the manifest expectation; a mismatch
 * remains a failed parity gate even when physical row counts happen to match.
 */
export const calculateImportedTableRowParity = ({
  expectedRows,
  importedRows,
  actualRows,
  referenceRowsExcluded,
}: ImportedTableRowParityInput): ImportedTableRowParityResult => {
  const sourceComparableRows = Math.max(0, actualRows - referenceRowsExcluded);
  const postImportRows = Math.max(0, sourceComparableRows - importedRows);
  const parityRows = sourceComparableRows - postImportRows;

  return {
    postImportRows,
    parityRows,
    delta: parityRows - expectedRows,
    importCountMatches: importedRows === expectedRows,
  };
};
