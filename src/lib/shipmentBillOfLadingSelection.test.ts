import { describe, expect, it } from 'vitest';
import type { BillOfLadingSelectionDocument } from './shipmentBillOfLadingSelection';
import { assignBillOfLadingDocument } from './shipmentBillOfLadingSelection';

const document = (overrides: Partial<BillOfLadingSelectionDocument> = {}): BillOfLadingSelectionDocument => ({
  id: 'doc-1',
  name: 'BL-2026.pdf',
  displayName: 'BL-2026.pdf',
  documentType: 'OTHER',
  ...overrides,
});

describe('bill-of-lading upload labeling', () => {
  it('sets the bill-of-lading type and a separate display name without changing the source filename', () => {
    const source = document();
    const [selected] = assignBillOfLadingDocument([source], '', source.id);

    expect(selected.documentType).toBe('BILL_OF_LADING');
    expect(selected.displayName).toBe('بارنامه — BL-2026.pdf');
    expect(selected.name).toBe('BL-2026.pdf');
  });

  it('moves the automatic label to the newly selected file and restores the previous file metadata', () => {
    const first = document({ id: 'first', name: 'first.pdf', displayName: 'First custom name' });
    const [firstSelected] = assignBillOfLadingDocument([first], '', first.id);
    const second = document({ id: 'second', name: 'second.pdf' });
    const [firstMoved, secondSelected] = assignBillOfLadingDocument(
      [firstSelected, second],
      first.id,
      second.id,
    );

    expect(firstMoved.documentType).toBe('OTHER');
    expect(firstMoved.displayName).toBe('First custom name');
    expect(firstMoved.billOfLadingAutoAssigned).toBe(false);
    expect(secondSelected.documentType).toBe('BILL_OF_LADING');
    expect(secondSelected.displayName).toBe('بارنامه — second.pdf');
    expect(secondSelected.name).toBe('second.pdf');
  });

  it('restores a document type and display name that were present before it was selected', () => {
    const invoice = document({
      id: 'invoice',
      name: 'invoice.pdf',
      displayName: 'فاکتور اولیه',
      documentType: 'COMMERCIAL_INVOICE',
    });
    const [selected] = assignBillOfLadingDocument([invoice], '', invoice.id);
    const [restored] = assignBillOfLadingDocument([selected], invoice.id, '');

    expect(restored.documentType).toBe('COMMERCIAL_INVOICE');
    expect(restored.displayName).toBe('فاکتور اولیه');
    expect(restored.name).toBe('invoice.pdf');
  });

  it('is idempotent when the same bill-of-lading file is selected again', () => {
    const source = document();
    const [first] = assignBillOfLadingDocument([source], '', source.id);
    const [second] = assignBillOfLadingDocument([first], source.id, source.id);

    expect(second.documentType).toBe('BILL_OF_LADING');
    expect(second.displayName).toBe('بارنامه — BL-2026.pdf');
    expect(second.billOfLadingPreviousDisplayName).toBe('BL-2026.pdf');
  });
});
