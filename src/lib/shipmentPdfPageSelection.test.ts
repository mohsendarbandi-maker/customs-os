import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createSelectedPdfPages, normalizeSelectedPdfPages, selectedPdfPageLabel } from './shipmentPdfPageSelection';

describe('shipment PDF bill-of-lading page selection', () => {
  it('normalizes, de-duplicates and sorts selected original page numbers', () => {
    expect(normalizeSelectedPdfPages(5, [4, 2, 4, 1, 0, 6, 2])).toEqual([1, 2, 4]);
  });
  it('requires at least one valid page', () => {
    expect(() => normalizeSelectedPdfPages(5, [])).toThrow('حداقل یک صفحه');
    expect(() => normalizeSelectedPdfPages(5, [0, 6])).toThrow('حداقل یک صفحه');
  });
  it('creates a selected-pages PDF without changing the original five-page file', async () => {
    const original = await PDFDocument.create();
    for (let index = 0; index < 5; index += 1) original.addPage([612, 792]);
    const originalBytes = await original.save();
    const originalBuffer = new ArrayBuffer(originalBytes.byteLength);
    new Uint8Array(originalBuffer).set(originalBytes);
    const originalFile = new File([originalBuffer], 'bill-of-lading-source.pdf', { type: 'application/pdf' });

    const selection = await createSelectedPdfPages(originalFile, [4, 2]);
    const untouchedOriginal = await PDFDocument.load(await originalFile.arrayBuffer());
    const selectedDocument = await PDFDocument.load(await selection.file.arrayBuffer());

    expect(selection.pageNumberMap).toEqual([2, 4]);
    expect(untouchedOriginal.getPageCount()).toBe(5);
    expect(selectedDocument.getPageCount()).toBe(2);
    expect(selection.file.name).toBe('bill-of-lading-source-pages-2-4.pdf');
  });

  it('formats selected original page numbers for the B/L label', () => {
    expect(selectedPdfPageLabel([1, 3, 5])).toBe('1، 3، 5');
  });
});
