import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createBillOfLadingPagesPdf, normalizeBillOfLadingPageNumbers } from '../src/lib/shipmentBillOfLadingPages';

describe('bill-of-lading PDF page selection', () => {
  it('normalizes selected page numbers without duplicates and preserves source order', () => {
    expect(normalizeBillOfLadingPageNumbers([4, 2, 4, 1], 5)).toEqual([1, 2, 4]);
  });

  it('rejects empty or out-of-range page selections', () => {
    expect(() => normalizeBillOfLadingPageNumbers([], 5)).toThrow('حداقل یک صفحه');
    expect(() => normalizeBillOfLadingPageNumbers([1, 6], 5)).toThrow('شماره یکی از صفحات');
  });

  it('creates a new PDF containing only selected pages and leaves the original unchanged', async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([300, 400]);
    sourcePdf.addPage([500, 600]);
    sourcePdf.addPage([700, 800]);
    const sourceFile = new File([new Uint8Array(await sourcePdf.save())], 'shipment.pdf', { type: 'application/pdf' });
    const derived = await createBillOfLadingPagesPdf(sourceFile, [3, 1]);
    const derivedPdf = await PDFDocument.load(await derived.arrayBuffer());
    const originalAfter = await PDFDocument.load(await sourceFile.arrayBuffer());
    expect(derived.name).toContain('صفحات 1_3');
    expect(derivedPdf.getPageCount()).toBe(2);
    expect(derivedPdf.getPages().map(page => page.getWidth())).toEqual([300, 700]);
    expect(originalAfter.getPageCount()).toBe(3);
  });
});
