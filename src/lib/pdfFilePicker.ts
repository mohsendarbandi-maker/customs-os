import { PDFDocument } from 'pdf-lib';

export type PickerOutputMode = 'original' | 'selected-pages';

export function normalizeSelectedPageIndexes(pageCount: number, selectedPageIndexes: readonly number[]): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1) throw new Error('تعداد صفحات معتبر نیست.');
  const unique = [...new Set(selectedPageIndexes)];
  if (!unique.length) throw new Error('حداقل یک صفحه را انتخاب کنید.');
  if (unique.some((index) => !Number.isInteger(index) || index < 0 || index >= pageCount)) {
    throw new Error('شماره یکی از صفحات انتخاب‌شده معتبر نیست.');
  }
  return unique.sort((left, right) => left - right);
}

export async function createPdfFromSelectedPages(file: File, selectedPageIndexes: readonly number[]): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const output = await PDFDocument.create();
  const mime = file.type.toLowerCase();
  const name = file.name.toLowerCase();

  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    const source = await PDFDocument.load(bytes);
    const indexes = normalizeSelectedPageIndexes(source.getPageCount(), selectedPageIndexes);
    const copied = await output.copyPages(source, indexes);
    copied.forEach((page) => output.addPage(page));
    return output.save({ useObjectStreams: true });
  }

  if (mime === 'image/png' || name.endsWith('.png')) {
    const image = await output.embedPng(bytes);
    const page = output.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    normalizeSelectedPageIndexes(1, selectedPageIndexes);
    return output.save({ useObjectStreams: true });
  }

  if (mime === 'image/jpeg' || name.endsWith('.jpg') || name.endsWith('.jpeg')) {
    const image = await output.embedJpg(bytes);
    const page = output.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    normalizeSelectedPageIndexes(1, selectedPageIndexes);
    return output.save({ useObjectStreams: true });
  }

  throw new Error('ساخت PDF از این نوع فایل پشتیبانی نمی‌شود.');
}

export function renamePickerFile(file: File, requestedName: string): File {
  const clean = requestedName.trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 140);
  const sourceName = file.name || 'document';
  const base = clean || sourceName;
  const hasExtension = /\.[a-z0-9]{1,10}$/i.test(base);
  const sourceExtension = sourceName.match(/\.[a-z0-9]{1,10}$/i)?.[0] || '';
  const finalName = hasExtension || !sourceExtension ? base : base + sourceExtension;
  if (finalName === sourceName) return file;
  const renamed = new File([file], finalName, { type: file.type, lastModified: file.lastModified });
  const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  if (relativePath) Object.defineProperty(renamed, 'webkitRelativePath', { configurable: true, value: relativePath });
  return renamed;
}
