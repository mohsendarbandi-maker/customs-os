import React, { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { Check, FileImage, FileText, Loader2, X } from 'lucide-react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { normalizeSelectedPageIndexes, renamePickerFile, type PickerOutputMode } from '../lib/pdfFilePicker';

GlobalWorkerOptions.workerSrc = workerUrl;

export type FilePickerHandle = { open: () => void };
type FilePickerKind = 'files' | 'directory' | 'zip';
type PickerPage = { index: number; thumbnailUrl: string; selected: boolean };
type PickerDraft = {
  id: string;
  file: File;
  displayName: string;
  pageCount: number;
  pages: PickerPage[];
  loading: boolean;
  error: string;
};
type FilePickerProps = {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  kind?: FilePickerKind;
  allowPageSelection?: boolean;
  initialOutputMode?: PickerOutputMode;
  onFilesSelected: (files: File[]) => void | Promise<void>;
};

const isPdf = (file: File) => file.type.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name);
const isPng = (file: File) => file.type.toLowerCase() === 'image/png' || /\.png$/i.test(file.name);
const isJpeg = (file: File) => file.type.toLowerCase() === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
const formatSize = (bytes: number) => bytes < 1024 * 1024
  ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
  : (bytes / (1024 * 1024)).toFixed(1) + ' MB';

const FilePicker = forwardRef<FilePickerHandle, FilePickerProps>(({
  accept = 'application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg',
  multiple = true,
  disabled = false,
  kind = 'files',
  allowPageSelection = true,
  initialOutputMode = 'selected-pages',
  onFilesSelected,
}, ref) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrls = useRef(new Set<string>());
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<PickerDraft[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useImperativeHandle(ref, () => ({
    open: () => {
      if (!disabled) {
        setError('');
        inputRef.current?.click();
      }
    },
  }), [disabled]);

  const revokeThumbnails = useCallback(() => {
    objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.current.clear();
  }, []);

  const setDraft = useCallback((id: string, update: (draft: PickerDraft) => PickerDraft) => {
    setDrafts((current) => current.map((draft) => draft.id === id ? update(draft) : draft));
  }, []);

  const makeThumbnailUrl = useCallback(async (canvas: HTMLCanvasElement): Promise<string> => {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('ساخت تصویر پیش‌نمایش ناموفق بود.')), 'image/jpeg', 0.72);
    });
    const url = URL.createObjectURL(blob);
    objectUrls.current.add(url);
    return url;
  }, []);

  const renderImagePreview = useCallback(async (draft: PickerDraft) => {
    const bitmap = await createImageBitmap(draft.file);
    try {
      const ratio = Math.min(1, 280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('مرورگر امکان ساخت پیش‌نمایش تصویر را ندارد.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const thumbnailUrl = await makeThumbnailUrl(canvas);
      canvas.width = 1;
      canvas.height = 1;
      setDraft(draft.id, (current) => ({
        ...current,
        pageCount: 1,
        pages: [{ index: 0, thumbnailUrl, selected: true }],
        loading: false,
      }));
    } finally {
      bitmap.close();
    }
  }, [makeThumbnailUrl, setDraft]);

  const renderPdfPreviews = useCallback(async (draft: PickerDraft) => {
    let pdf: PDFDocumentProxy | null = null;
    try {
      const data = new Uint8Array(await draft.file.arrayBuffer());
      pdf = await getDocument({ data, isEvalSupported: false }).promise;
      setDraft(draft.id, (current) => ({ ...current, pageCount: pdf!.numPages }));
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const unit = page.getViewport({ scale: 1 });
        const scale = Math.min(0.38, 260 / Math.max(unit.width, unit.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('مرورگر امکان ساخت پیش‌نمایش صفحه را ندارد.');
        await page.render({ canvasContext: context, viewport }).promise;
        const thumbnailUrl = await makeThumbnailUrl(canvas);
        canvas.width = 1;
        canvas.height = 1;
        page.cleanup();
        setDraft(draft.id, (current) => ({
          ...current,
          pages: [...current.pages, { index: pageNumber - 1, thumbnailUrl, selected: true }],
        }));
      }
      setDraft(draft.id, (current) => ({ ...current, loading: false }));
    } catch (reason) {
      setDraft(draft.id, (current) => ({
        ...current,
        loading: false,
        error: reason instanceof Error ? reason.message : 'پیش‌نمایش PDF ناموفق بود.',
      }));
    } finally {
      if (pdf) await pdf.destroy();
    }
  }, [makeThumbnailUrl, setDraft]);

  const onInputChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (!picked.length) return;
    if (kind === 'zip' && picked.length > 1) {
      setError('برای بازیابی، فقط یک فایل ZIP انتخاب کنید.');
      return;
    }
    if (!multiple && picked.length > 1) picked.splice(1);
    revokeThumbnails();
    setError('');
    const nextDrafts = picked.map((file) => ({
      id: crypto.randomUUID(),
      file,
      displayName: file.name,
      pageCount: 0,
      pages: [],
      loading: kind === 'files' && (isPdf(file) || isPng(file) || isJpeg(file)),
      error: '',
    }));
    setDrafts(nextDrafts);
    setOpen(true);
    if (kind !== 'files') return;
    for (const draft of nextDrafts) {
      if (isPdf(draft.file)) await renderPdfPreviews(draft);
      else if (isPng(draft.file) || isJpeg(draft.file)) {
        try {
          await renderImagePreview(draft);
        } catch (reason) {
          setDraft(draft.id, (current) => ({
            ...current,
            loading: false,
            error: reason instanceof Error ? reason.message : 'پیش‌نمایش تصویر ناموفق بود.',
          }));
        }
      }
    }
  }, [kind, multiple, renderImagePreview, renderPdfPreviews, revokeThumbnails, setDraft]);

  const togglePage = (draftId: string, pageIndex: number) => {
    setDraft(draftId, (current) => ({
      ...current,
      pages: current.pages.map((page) => page.index === pageIndex ? { ...page, selected: !page.selected } : page),
    }));
  };

  const selectAll = (draftId: string, selected: boolean) => {
    setDraft(draftId, (current) => ({
      ...current,
      pages: current.pages.map((page) => ({ ...page, selected })),
    }));
  };

  const createSelectedPdf = (file: File, selectedPageIndexes: number[]) => new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/pdfPageSelection.worker.ts', import.meta.url), { type: 'module' });
    const id = crypto.randomUUID();
    worker.onmessage = (event: MessageEvent<{ id: string; bytes?: ArrayBuffer; error?: string }>) => {
      if (event.data.id !== id) return;
      worker.terminate();
      if (event.data.error || !event.data.bytes) reject(new Error(event.data.error || 'ساخت PDF انتخاب‌شده ناموفق بود.'));
      else resolve(new Uint8Array(event.data.bytes));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'پردازش PDF در Web Worker ناموفق بود.'));
    };
    worker.postMessage({ id, file, selectedPageIndexes });
  });

  const finish = async (mode: PickerOutputMode) => {
    setWorking(true);
    setError('');
    try {
      const selectedFiles: File[] = [];
      for (const draft of drafts) {
        if (mode === 'selected-pages' && allowPageSelection && draft.pageCount > 0) {
          const indexes = normalizeSelectedPageIndexes(
            draft.pageCount,
            draft.pages.filter((page) => page.selected).map((page) => page.index),
          );
          const bytes = await createSelectedPdf(draft.file, indexes);
          const base = (draft.displayName.trim() || draft.file.name).replace(/\.[^.]+$/, '');
          selectedFiles.push(new File([bytes], (base || 'document') + '.pdf', {
            type: 'application/pdf',
            lastModified: draft.file.lastModified,
          }));
        } else {
          selectedFiles.push(renamePickerFile(draft.file, draft.displayName));
        }
      }
      await onFilesSelected(selectedFiles);
      revokeThumbnails();
      setDrafts([]);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'آماده‌سازی فایل‌ها ناموفق بود.');
    } finally {
      setWorking(false);
    }
  };

  const close = () => {
    if (working) return;
    revokeThumbnails();
    setDrafts([]);
    setOpen(false);
    setError('');
  };

  const inputModeProps = kind === 'directory'
    ? ({ webkitdirectory: 'true', directory: 'true' } as unknown as React.InputHTMLAttributes<HTMLInputElement>)
    : {};
  const inputAccept = kind === 'zip' ? '.zip,application/zip,application/x-zip-compressed' : accept;

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={inputAccept}
        multiple={kind === 'directory' || multiple}
        disabled={disabled}
        className="hidden"
        aria-label={kind === 'directory' ? 'انتخاب پوشه' : kind === 'zip' ? 'انتخاب فایل ZIP' : 'انتخاب فایل'}
        {...inputModeProps}
        onChange={(event) => void onInputChange(event)}
      />
      {open && (
        <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="shared-file-picker-title" dir="rtl" className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl sm:rounded-2xl">
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] p-4">
              <div className="min-w-0">
                <h2 id="shared-file-picker-title" className="font-black">{kind === 'directory' ? 'انتخاب پوشه' : kind === 'zip' ? 'انتخاب فایل ZIP' : 'انتخاب و آماده‌سازی فایل'}</h2>
                <p className="mt-1 text-xs text-[var(--muted)]">فایل‌ها در مرورگر پردازش می‌شوند؛ مسیر ذخیره‌سازی فعلی تغییری نمی‌کند.</p>
              </div>
              <button type="button" onClick={close} disabled={working} className="shrink-0 rounded-lg border border-[var(--border)] p-2" aria-label="بستن"><X size={18}/></button>
            </header>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
              {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">{error}</div>}
              {drafts.map((draft) => (
                <article key={draft.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="flex items-start gap-3">
                    {kind === 'files' ? <FileText size={19} className="mt-1 shrink-0 text-[var(--primary)]"/> : <FileImage size={19} className="mt-1 shrink-0 text-[var(--primary)]"/>}
                    <div className="min-w-0 flex-1">
                      <div className="break-all text-xs font-bold">{draft.file.name}</div>
                      <div className="mt-1 text-[10px] text-[var(--muted)]">{formatSize(draft.file.size)}{draft.pageCount ? ' · ' + draft.pageCount + ' صفحه' : ''}</div>
                      <label className="mt-2 block text-xs">
                        <span className="mb-1 block text-[var(--muted)]">نام این فایل</span>
                        <input value={draft.displayName} onChange={(event) => setDraft(draft.id, (current) => ({ ...current, displayName: event.target.value }))} disabled={working} className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"/>
                      </label>
                    </div>
                  </div>
                  {draft.loading && <div className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]"><Loader2 size={15} className="animate-spin"/>در حال ساخت پیش‌نمایش ترتیبی صفحات…</div>}
                  {draft.error && <p className="mt-2 text-xs text-amber-600">{draft.error}؛ می‌توانید فایل اصلی را همچنان انتخاب کنید.</p>}
                  {draft.pages.length > 0 && allowPageSelection && (
                    <>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold">انتخاب صفحات</span>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => selectAll(draft.id, true)} disabled={working} className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[10px]">انتخاب همه</button>
                          <button type="button" onClick={() => selectAll(draft.id, false)} disabled={working} className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[10px]">لغو همه</button>
                        </div>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                        {draft.pages.map((page) => (
                          <button key={page.index} type="button" aria-pressed={page.selected} onClick={() => togglePage(draft.id, page.index)} disabled={working} className={'rounded-lg border p-2 text-right ' + (page.selected ? 'border-blue-500 bg-blue-500/10' : 'border-[var(--border)] bg-[var(--surface)]')}>
                            <img src={page.thumbnailUrl} alt={'پیش‌نمایش صفحه ' + (page.index + 1)} loading="lazy" className="mx-auto h-28 w-full object-contain bg-white"/>
                            <span className="mt-1 flex items-center justify-between text-[10px]"><span>صفحه {page.index + 1}</span>{page.selected && <Check size={13} className="text-blue-500"/>}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </article>
              ))}
              {!drafts.length && <div className="p-8 text-center text-sm text-[var(--muted)]">فایلی انتخاب نشده است.</div>}
            </div>
            <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--border)] p-3">
              <button type="button" onClick={close} disabled={working} className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-xs font-bold">انصراف</button>
              <button type="button" onClick={() => void finish('original')} disabled={working || !drafts.length} className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-xs font-bold" aria-pressed={initialOutputMode === 'original'}>استفاده از فایل اصلی</button>
              {allowPageSelection && kind === 'files' && (
                <button type="button" onClick={() => void finish('selected-pages')} disabled={working || !drafts.length || drafts.some((draft) => draft.loading || draft.error && draft.pageCount === 0)} className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-black text-white disabled:opacity-40" aria-pressed={initialOutputMode === 'selected-pages'}>
                  {working ? <Loader2 size={15} className="ml-1 inline animate-spin"/> : null}ساخت PDF از صفحات انتخاب‌شده
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </>
  );
});

FilePicker.displayName = 'FilePicker';
export { FilePicker };
