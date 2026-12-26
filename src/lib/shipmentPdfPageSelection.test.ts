import { describe, expect, it } from 'vitest';
import { normalizeSelectedPdfPages, selectedPdfPageLabel } from './shipmentPdfPageSelection';

describe('shipment PDF bill-of-lading page selection', () => {
  it('normalizes, de-duplicates and sorts selected original page numbers', () => {
    expect(normalizeSelectedPdfPages(5, [4, 2, 4, 1, 0, 6, 2])).toEqual([1, 2, 4]);
  });
  it('requires at least one valid page', () => {
    expect(() => normalizeSelectedPdfPages(5, [])).toThrow('حداقل یک صفحه');
    expect(() => normalizeSelectedPdfPages(5, [0, 6])).toThrow('حداقل یک صفحه');
  });
  it('formats selected original page numbers for the B/L label', () => {
    expect(selectedPdfPageLabel([1, 3, 5])).toBe('1، 3، 5');
  });
});
