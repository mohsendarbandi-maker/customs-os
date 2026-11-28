import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Search, X } from 'lucide-react';
import {
  listCloudflareFileManagerFiles,
  listCloudflareFileManagerFolders,
  type CloudflareFileManagerFile,
} from '../../lib/cloudflareFileManager';

export type FileManagerFileReference = {
  id: string; folder_id: string; original_name: string; mime_type: string;
  size_bytes: number; file_asset_id: string | null; storage_path: string | null;
  created_at: string; folder_name?: string;
};
type Props = {
  open: boolean; organizationId: string; shipmentId: string; clientId?: string | null;
  onClose: () => void; onSelect: (file: FileManagerFileReference) => void;
};
const supported = (file: Pick<CloudflareFileManagerFile, 'original_name' | 'mime_type'>) => {
  const name = file.original_name.toLowerCase();
  const mime = file.mime_type.toLowerCase();
  return mime === 'application/pdf' || mime === 'image/jpeg' || mime === 'image/png' ||
    /\.(pdf|jpe?g|png)$/.test(name);
};
const formatSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'اندازه نامشخص';
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB';
};

export const FileManagerFilePicker: React.FC<Props> = ({ open, shipmentId, clientId, onClose, onSelect }) => {
  const [files, setFiles] = useState<FileManagerFileReference[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !shipmentId) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    void (async () => {
      try {
        const { folders } = await listCloudflareFileManagerFolders();
        const targetFolders = folders.filter(folder =>
          folder.shipment_id === shipmentId ||
          (clientId && folder.client_id === clientId && folder.shipment_id === null),
        );
        const groups = await Promise.all(targetFolders.map(async folder => {
          const rows: CloudflareFileManagerFile[] = [];
          for (let offset = 0; ; offset += 100) {
            const result = await listCloudflareFileManagerFiles(folder.id, 100, offset);
            rows.push(...result.items);
            if (rows.length >= result.total || result.items.length < 100) break;
          }
          return rows.map(file => ({ file, folderName: folder.display_name }));
        }));
        const unique = new Map<string, FileManagerFileReference>();
        for (const group of groups) {
          for (const item of group) {
            const file = item.file;
            if (!file.is_archived && (file.file_asset_id || file.storage_path) && supported(file) && !unique.has(file.id)) {
              unique.set(file.id, {
                id: file.id, folder_id: file.folder_id, original_name: file.original_name,
                mime_type: file.mime_type, size_bytes: file.size_bytes,
                file_asset_id: file.file_asset_id, storage_path: file.storage_path,
                created_at: file.created_at, folder_name: item.folderName,
              });
            }
          }
        }
        if (!cancelled) setFiles([...unique.values()].sort((a,b)=>b.created_at.localeCompare(a.created_at)));
      } catch {
        if (!cancelled) setError('فهرست اسناد از Cloudflare دریافت نشد؛ دوباره تلاش کنید.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, shipmentId, clientId]);

  if (!open) return null;
  const filtered = files.filter(file =>
    (file.original_name + ' ' + (file.folder_name || '')).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="presentation" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="file-manager-picker-title"
        dir="rtl" className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border app-border bg-[var(--surface)] shadow-2xl sm:rounded-2xl"
        onClick={event => event.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b app-border p-4">
          <div>
            <h2 id="file-manager-picker-title" className="font-black">انتخاب سند از فایل‌منیجر</h2>
            <p className="mt-1 text-xs app-muted">سند موجود به اظهار متصل می‌شود؛ دوباره آپلود نمی‌شود.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border app-border p-2" aria-label="بستن"><X size={18}/></button>
        </header>
        <div className="border-b app-border p-3">
          <label className="flex items-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] px-3">
            <Search size={16} className="app-muted"/>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="جست‌وجو نام سند…" className="min-w-0 flex-1 bg-transparent py-3 text-sm outline-none"/>
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {loading && <div className="flex items-center justify-center gap-2 p-8 text-sm app-muted"><Loader2 size={18} className="animate-spin"/>در حال دریافت اسناد…</div>}
          {error && <div role="alert" className="rounded-xl border border-red-500/30 p-3 text-sm text-red-500">{error}</div>}
          {!loading && !error && filtered.length === 0 && <p className="p-8 text-center text-sm app-muted">در پوشه محموله یا پوشه صاحب کالا سند PDF/JPG/PNG پیدا نشد.</p>}
          <div className="space-y-2">
            {filtered.map(file => (
              <button key={file.id} type="button" onClick={() => onSelect(file)}
                className="flex w-full items-center gap-3 rounded-xl border app-border p-3 text-right transition hover:border-[var(--primary)]">
                <span className="rounded-lg bg-[var(--surface-2)] p-2"><FileText size={20}/></span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-bold">{file.original_name}</span>
                  <span className="mt-1 block text-xs app-muted">{file.folder_name} · {formatSize(Number(file.size_bytes))}</span>
                </span>
                <span className="shrink-0 rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs font-bold">انتخاب</span>
              </button>
            ))}
          </div>
        </div>
        <footer className="border-t app-border p-3 text-left">
          <button type="button" onClick={onClose} className="rounded-xl border app-border px-4 py-2 text-sm font-bold">انصراف</button>
        </footer>
      </section>
    </div>
  );
};
