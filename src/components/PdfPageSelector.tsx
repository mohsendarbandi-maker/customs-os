import React from 'react';
import { ArrowDown, ArrowUp, Check, FilePlus2, Loader2 } from 'lucide-react';

export type PdfPageSelectorItem = {
  id: string;
  documentId: string;
  pageIndex: number;
  thumbnail: string;
  rotation: number;
  selected: boolean;
  label: string;
};

export type PdfPageSelectorSource = {
  id: string;
  file: Pick<File, 'name'>;
};

type PdfPageSelectorProps = {
  pages: readonly PdfPageSelectorItem[];
  documents: readonly PdfPageSelectorSource[];
  busy?: boolean;
  onToggleSelection: (id: string) => void;
  onChangeLabel: (id: string, label: string) => void;
  onMovePage: (index: number, offset: -1 | 1) => void;
  onReorderPage: (sourceIndex: number, targetIndex: number) => void;
  onRequestAddFiles: () => void;
};

export const PdfPageSelector: React.FC<PdfPageSelectorProps> = ({
  pages,
  documents,
  busy = false,
  onToggleSelection,
  onChangeLabel,
  onMovePage,
  onReorderPage,
  onRequestAddFiles,
}) => {
  const handleDrop = (event: React.DragEvent<HTMLElement>, targetIndex: number) => {
    event.preventDefault();
    const sourceIndex = Number(event.dataTransfer.getData('text/page-index'));
    if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= pages.length || sourceIndex === targetIndex) return;
    onReorderPage(sourceIndex, targetIndex);
  };

  return (
    <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-black">ترتیب صفحات</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">برای تغییر ترتیب، صفحه را بکشید یا از فلش‌های بالا و پایین استفاده کنید.</p>
        </div>
        {busy && <span className="inline-flex items-center gap-2 text-xs text-blue-400"><Loader2 className="animate-spin" size={16}/> در حال پردازش…</span>}
      </div>
      {pages.length ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
          {pages.map((page, index) => {
            const source = documents.find((document) => document.id === page.documentId);
            return (
              <article
                key={page.id}
                draggable={!busy}
                onDragStart={(event) => event.dataTransfer.setData('text/page-index', String(index))}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => handleDrop(event, index)}
                className={'group overflow-hidden rounded-xl border p-2 transition ' + (page.selected ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/30' : 'border-[var(--border)] bg-[var(--surface-2)]')}
              >
                <button type="button" onClick={() => onToggleSelection(page.id)} className="block w-full text-right" aria-pressed={page.selected}>
                  <div className="relative flex h-40 items-center justify-center overflow-hidden rounded-lg bg-white">
                    <img
                      src={page.thumbnail}
                      alt={'پیش‌نمایش صفحه ' + (page.pageIndex + 1)}
                      className="max-h-full max-w-full object-contain transition"
                      style={{ transform: 'rotate(' + page.rotation + 'deg)' }}
                    />
                    <span className="absolute bottom-1 left-1 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] text-white">صفحه اصلی {page.pageIndex + 1}</span>
                    {page.selected && <span className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-blue-600 text-white"><Check size={14}/></span>}
                  </div>
                  <div className="mt-2 truncate text-xs font-bold">{source?.file.name || 'PDF'}</div>
                </button>
                <input
                  value={page.label}
                  onChange={(event) => onChangeLabel(page.id, event.target.value)}
                  aria-label="نام پیشنهادی صفحه"
                  className="mt-2 min-h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px]"
                  placeholder="نام سند این صفحه"
                />
                <div className="mt-2 flex items-center justify-between gap-1">
                  <span className="text-[10px] text-[var(--muted)]">ترتیب خروجی: {index + 1}</span>
                  <div className="flex gap-1">
                    <button type="button" title="بالا" onClick={() => onMovePage(index, -1)} disabled={busy || index === 0} className="rounded-md border border-[var(--border)] p-1 disabled:opacity-30"><ArrowUp size={13}/></button>
                    <button type="button" title="پایین" onClick={() => onMovePage(index, 1)} disabled={busy || index === pages.length - 1} className="rounded-md border border-[var(--border)] p-1 disabled:opacity-30"><ArrowDown size={13}/></button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="grid min-h-72 place-items-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-6 text-center">
          <div className="space-y-3">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-500/10 text-blue-400"><FilePlus2 size={26}/></div>
            <div className="font-bold">فایل PDF را به این محیط اضافه کنید</div>
            <p className="max-w-sm text-xs leading-6 text-[var(--muted)]">می‌توانید PDF و تصویرهای کالا یا لیبل را بارگذاری کنید، یا چند فایل را در چند نوبت از فایل‌منیجر فراخوانی کنید.</p>
            <button type="button" onClick={onRequestAddFiles} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white">انتخاب فایل</button>
          </div>
        </div>
      )}
    </div>
  );
};
