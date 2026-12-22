export type BillOfLadingSelectionDocument = {
  id: string;
  name: string;
  displayName: string;
  documentType: string;
  billOfLadingAutoAssigned?: boolean;
  billOfLadingPreviousDocumentType?: string;
  billOfLadingPreviousDisplayName?: string;
};

/**
 * Applies the bill-of-lading label without changing the source filename.
 * Only metadata created by this selector is reverted when selection moves.
 */
export function assignBillOfLadingDocument<T extends BillOfLadingSelectionDocument>(
  documents: readonly T[],
  previousSelectedId: string,
  nextSelectedId: string,
): T[] {
  return documents.map((original) => {
    let document = original;

    if (
      previousSelectedId &&
      previousSelectedId !== nextSelectedId &&
      document.id === previousSelectedId &&
      document.billOfLadingAutoAssigned
    ) {
      document = {
        ...document,
        documentType: document.billOfLadingPreviousDocumentType || 'OTHER',
        displayName: document.billOfLadingPreviousDisplayName || document.name,
        billOfLadingAutoAssigned: false,
        billOfLadingPreviousDocumentType: undefined,
        billOfLadingPreviousDisplayName: undefined,
      };
    }

    if (document.id === nextSelectedId) {
      const previousDocumentType = document.billOfLadingAutoAssigned
        ? document.billOfLadingPreviousDocumentType || 'OTHER'
        : document.documentType;
      const previousDisplayName = document.billOfLadingAutoAssigned
        ? document.billOfLadingPreviousDisplayName || document.displayName
        : document.displayName;

      document = {
        ...document,
        documentType: 'BILL_OF_LADING',
        displayName: 'بارنامه — ' + document.name,
        billOfLadingAutoAssigned: true,
        billOfLadingPreviousDocumentType: previousDocumentType,
        billOfLadingPreviousDisplayName: previousDisplayName,
      };
    }

    return document;
  });
}
