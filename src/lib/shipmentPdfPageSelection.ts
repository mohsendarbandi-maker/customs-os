import { PDFDocument } from 'pdf-lib';

export function normalizeSelectedPdfPages(pageCount: number, selectedPages: readonly number[]): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error('تعداد صفحات PDF معتبر نیست.');
  const pages = [...new Set(selectedPages.filter((page) => Number.isInteger(page) && page >= 1 && page <= pageCount))].sort((a, b) => a - b);
  if (!pages.length) throw new Error('حداقل یک صفحه را برای بارنامه انتخاب کن.');
  if (pages.length > 48) throw new Error('برای تحلیل هم‌زمان حداکثر ۴۸ صفحه انتخاب کن.');
  return pages;
}

export function selectedPdfPageLabel(pages: readonly number[]): string { return pages.join('، '); }

export async function createSelectedPdfPages(sourceFile: File, selectedPages: readonly number[]): Promise<{ file: File; pageNumberMap: number[] }> {
  const source = await PDFDocument.load(await sourceFile.arrayBuffer());
  const pageNumberMap = normalizeSelectedPdfPages(source.getPageCount(), selectedPages);
  const result = await PDFDocument.create();
  const copied = await result.copyPages(source, pageNumberMap.map((pageNumber) => pageNumber - 1));
  copied.forEach((page) => result.addPage(page));
  const bytes = await result.save();
  const pdfBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(pdfBuffer).set(bytes);
  const baseName = sourceFile.name.replace(/\.pdf$/i, '') || 'bill-of-lading';
  const file = new File([pdfBuffer], baseName + '-pages-' + pageNumberMap.join('-') + '.pdf', {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
  return { file, pageNumberMap };
}
