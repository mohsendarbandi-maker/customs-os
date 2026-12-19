import { degrees, PDFDocument } from 'pdf-lib';
import type { PdfPageSelectorItem } from '../components/PdfPageSelector';

export type PdfPageSelectionEntry = {
  pageNumber: number;
  label: string;
  rotation: number;
  order: number;
};

const normalizeRotation = (value: number) => {
  const normalized = ((Math.round(value / 90) * 90) % 360 + 360) % 360;
  return normalized;
};

export const buildPdfPageSelection = (
  pages: readonly PdfPageSelectorItem[],
): PdfPageSelectionEntry[] => pages
  .map((page, index) => ({ page, index }))
  .filter(({ page }) => page.selected)
  .map(({ page, index }) => ({
    pageNumber: page.pageIndex + 1,
    label: page.label.trim().slice(0, 120) || 'صفحه ' + (page.pageIndex + 1),
    rotation: normalizeRotation(page.rotation),
    order: index,
  }));

export const validatePdfPageSelection = (
  value: unknown,
  pageCount: number,
): PdfPageSelectionEntry[] => {
  if (!Array.isArray(value) || value.length > 500) {
    throw new Error('فهرست صفحات انتخاب‌شده معتبر نیست.');
  }
  const pages = value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('اطلاعات یکی از صفحات انتخاب‌شده معتبر نیست.');
    }
    const candidate = entry as Record<string, unknown>;
    const pageNumber = Number(candidate.pageNumber);
    const order = Number(candidate.order);
    const rotation = Number(candidate.rotation ?? 0);
    const label = typeof candidate.label === 'string' ? candidate.label.trim().slice(0, 120) : '';
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount) {
      throw new Error('شماره یکی از صفحات انتخاب‌شده خارج از محدوده فایل است.');
    }
    if (!Number.isSafeInteger(order) || order < 0 || order >= 500) {
      throw new Error('ترتیب یکی از صفحات انتخاب‌شده معتبر نیست.');
    }
    if (![0, 90, 180, 270].includes(rotation)) {
      throw new Error('زاویه چرخش یکی از صفحات انتخاب‌شده معتبر نیست.');
    }
    if (!label) throw new Error('نام یکی از صفحات انتخاب‌شده خالی است.');
    return { pageNumber, label, rotation, order };
  });
  const pageNumbers = new Set(pages.map(page => page.pageNumber));
  const orders = new Set(pages.map(page => page.order));
  if (pageNumbers.size !== pages.length || orders.size !== pages.length) {
    throw new Error('صفحات انتخاب‌شده تکراری هستند.');
  }
  return pages.sort((a, b) => a.order - b.order);
};

export const createSelectedPdfBytes = async (
  sourceFile: Blob,
  selection: readonly PdfPageSelectionEntry[],
): Promise<Uint8Array> => {
  if (!selection.length) throw new Error('ابتدا صفحه‌های مربوط به این بخش را انتخاب کنید.');
  const source = await PDFDocument.load(await sourceFile.arrayBuffer());
  const pages = validatePdfPageSelection(selection, source.getPageCount());
  const output = await PDFDocument.create();

  for (const item of pages) {
    const [page] = await output.copyPages(source, [item.pageNumber - 1]);
    if (item.rotation) {
      page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
    }
    output.addPage(page);
  }

  return output.save();
};
