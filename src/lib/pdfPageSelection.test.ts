import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  buildPdfPageSelection,
  createSelectedPdfBytes,
  validatePdfPageSelection,
} from './pdfPageSelection';

describe('PDF page selection for a form section', () => {
  it('records only selected original pages and preserves their reordered sequence', () => {
    const selection = buildPdfPageSelection([
      { id: 'p1', documentId: 'd1', pageIndex: 0, thumbnail: '', rotation: 0, selected: true, label: 'صورت اول' },
      { id: 'p2', documentId: 'd1', pageIndex: 1, thumbnail: '', rotation: 0, selected: false, label: 'صفحه ۲' },
      { id: 'p3', documentId: 'd1', pageIndex: 2, thumbnail: '', rotation: 90, selected: true, label: 'بارنامه' },
    ]);

    expect(selection).toEqual([
      { pageNumber: 1, label: 'صورت اول', rotation: 0, order: 0 },
      { pageNumber: 3, label: 'بارنامه', rotation: 90, order: 2 },
    ]);
  });

  it('rejects duplicate pages, invalid rotations and out-of-range page numbers', () => {
    expect(() => validatePdfPageSelection([
      { pageNumber: 1, label: 'A', rotation: 0, order: 0 },
      { pageNumber: 1, label: 'B', rotation: 0, order: 1 },
    ], 3)).toThrow('تکراری');

    expect(() => validatePdfPageSelection([
      { pageNumber: 4, label: 'A', rotation: 0, order: 0 },
    ], 3)).toThrow('خارج از محدوده');

    expect(() => validatePdfPageSelection([
      { pageNumber: 1, label: 'A', rotation: 45, order: 0 },
    ], 3)).toThrow('زاویه چرخش');
  });

  it('creates a subset for extraction without altering the source PDF', async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 400]);
    source.addPage([500, 600]);
    source.addPage([700, 800]);
    const originalBytes = await source.save();
    const sourceBlob = new Blob([Uint8Array.from(originalBytes).buffer]);

    const selectedBytes = await createSelectedPdfBytes(sourceBlob, [
      { pageNumber: 3, label: 'صفحه سوم', rotation: 90, order: 0 },
      { pageNumber: 1, label: 'صفحه اول', rotation: 0, order: 1 },
    ]);

    const selected = await PDFDocument.load(selectedBytes);
    const originalAfter = await PDFDocument.load(await sourceBlob.arrayBuffer());

    expect(selected.getPageCount()).toBe(2);
    expect(selected.getPages().map(page => page.getWidth())).toEqual([700, 300]);
    expect(selected.getPages()[0].getRotation().angle).toBe(90);
    expect(originalAfter.getPageCount()).toBe(3);
    expect(originalAfter.getPages().map(page => page.getWidth())).toEqual([300, 500, 700]);
  });
});
