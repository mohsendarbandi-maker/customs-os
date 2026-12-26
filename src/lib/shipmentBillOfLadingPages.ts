import { PDFDocument } from 'pdf-lib';

export function normalizeBillOfLadingPageNumbers(pageNumbers: number[], pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error('تعداد صفحات PDF معتبر نیست.');
  const unique = [...new Set(pageNumbers)];
  if (!unique.length) throw new Error('حداقل یک صفحه را برای بارنامه انتخاب کنید.');
  if (unique.some((page) => !Number.isInteger(page) || page < 1 || page > pageCount)) {
    throw new Error('شماره یکی از صفحات انتخاب‌شده معتبر نیست؛ دوباره صفحات را انتخاب کنید.');
  }
  return unique.sort((a, b) => a - b);
}

/** Creates a new PDF containing only the chosen source pages; sourceFile is never modified. */
export async function createBillOfLadingPagesPdf(sourceFile: File, pageNumbers: number[]): Promise<File> {
  if (sourceFile.type !== 'application/pdf' && !/\.pdf$/i.test(sourceFile.name)) {
    throw new Error('انتخاب صفحه فقط برای فایل PDF امکان‌پذیر است.');
  }
  const source = await PDFDocument.load(await sourceFile.arrayBuffer());
  const selectedPages = normalizeBillOfLadingPageNumbers(pageNumbers, source.getPageCount());
  const output = await PDFDocument.create();
  const copiedPages = await output.copyPages(source, selectedPages.map((page) => page - 1));
  copiedPages.forEach((page) => output.addPage(page));
  const bytes = await output.save({ useObjectStreams: true });
  const baseName = sourceFile.name.replace(/\.pdf$/i, '').trim() || 'سند';
  return new File([new Uint8Array(bytes)], baseName + ' — صفحات ' + selectedPages.join('-') + ' — بارنامه.pdf', {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
}
