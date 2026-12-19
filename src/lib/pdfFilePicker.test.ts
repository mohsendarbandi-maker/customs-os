import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createPdfFromSelectedPages, normalizeSelectedPageIndexes, renamePickerFile } from './pdfFilePicker';

describe('shared PDF file picker', () => {
  it('normalizes and validates zero-based page selections', () => {
    expect(normalizeSelectedPageIndexes(5, [3, 0, 3, 2])).toEqual([0, 2, 3]);
    expect(() => normalizeSelectedPageIndexes(3, [])).toThrow('حداقل یک صفحه');
    expect(() => normalizeSelectedPageIndexes(3, [3])).toThrow('معتبر نیست');
  });

  it('creates a new PDF containing only the selected source pages', async () => {
    const source = await PDFDocument.create();
    source.addPage([100, 100]);
    source.addPage([200, 200]);
    source.addPage([300, 300]);
    const file = new File([await source.save()], 'three-pages.pdf', { type: 'application/pdf' });

    const selected = await createPdfFromSelectedPages(file, [2, 0]);
    const parsed = await PDFDocument.load(selected);

    expect(parsed.getPageCount()).toBe(2);
    expect(parsed.getPage(0).getWidth()).toBe(100);
    expect(parsed.getPage(1).getWidth()).toBe(300);
  });

  it('keeps the original file when the requested display name is unchanged', () => {
    const file = new File(['source'], 'invoice.pdf', { type: 'application/pdf' });
    expect(renamePickerFile(file, 'invoice.pdf')).toBe(file);
    expect(renamePickerFile(file, 'custom-name').name).toBe('custom-name.pdf');
  });
  it('preserves webkitRelativePath when a directory item is renamed', () => {
    const file = new File(['source'], 'invoice.pdf', { type: 'application/pdf' }) as File & { webkitRelativePath?: string };
    Object.defineProperty(file, 'webkitRelativePath', { configurable: true, value: 'Vendor/Shipment/invoice.pdf' });
    const renamed = renamePickerFile(file, 'invoice-scanned') as File & { webkitRelativePath?: string };
    expect(renamed.name).toBe('invoice-scanned.pdf');
    expect(renamed.webkitRelativePath).toBe('Vendor/Shipment/invoice.pdf');
  });
});
