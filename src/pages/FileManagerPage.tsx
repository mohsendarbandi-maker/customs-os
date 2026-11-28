import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Check, ChevronRight, Download, FileText, Folder, FolderPlus, Loader2, MoveRight, Pencil, RefreshCw, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { CloudflareTransferNotice } from '../components/CloudflareTransferNotice';
import {
  archiveCloudflareFileManagerFile, createCloudflareFileManagerFolder,
  createCloudflareFileManagerUploadIdempotencyKey, deleteCloudflareFileManagerFolder,
  downloadCloudflareFileManagerFile, getCloudflareFileManagerArchiveStatus,
  listCloudflareFileManagerFiles, listCloudflareFileManagerFolders,
  moveCloudflareFileManagerFile, renameCloudflareFileManagerFolder,
  restoreCloudflareFileManagerFile, searchCloudflareFileManager,
  updateCloudflareFileManagerFile, uploadCloudflareFileManagerFile,
  type CloudflareFileManagerFile, type CloudflareFileManagerFolder,
  type CloudflareFileManagerArchiveStatus,
} from '../lib/cloudflareFileManager';

const DOCUMENT_TYPES = [
  ['bill_of_lading', 'بارنامه'], ['commercial_invoice', 'فاکتور تجاری'],
  ['packing_list', 'لیست عدل‌بندی'], ['warehouse_receipt', 'قبض انبار'],
  ['insurance', 'بیمه‌نامه'], ['customs_declaration', 'اظهارنامه'],
  ['permit', 'مجوز'], ['other', 'سایر اسناد'],
] as const;
const OPERATION_SECTIONS = [
  ['evaluation', 'ارزیابی'], ['expertise', 'کارشناسی'], ['cashier', 'صندوق'],
  ['loading_permit', 'مجوز بارگیری'], ['exit', 'خروج'], ['port_charges', 'هزینه‌های بندری'],
] as const;
const formatSize = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return 'اندازه نامشخص';
  return value < 1024 * 1024 ? Math.max(1, Math.round(value / 1024)) + ' KB' : (value / (1024 * 1024)).toFixed(1) + ' MB';
};
const safeError = (reason: unknown, fallback: string) =>
  reason instanceof Error && reason.message && !/^[A-Z0-9_]{3,}$/.test(reason.message) ? reason.message : fallback;
const displayName = (file: CloudflareFileManagerFile) => {
  const name = file.metadata?.documentName;
  return typeof name === 'string' && name.trim() ? name : file.original_name;
};

export const FileManagerPage: React.FC = () => {
  const { profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const [folders, setFolders] = useState<CloudflareFileManagerFolder[]>([]);
  const [files, setFiles] = useState<CloudflareFileManagerFile[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState(params.get('folderId') || '');
  const [archiveStatus, setArchiveStatus] = useState<CloudflareFileManagerArchiveStatus | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchHits, setSearchHits] = useState<Array<{entity_type:string;entity_id:string;title:string;details:string|null;folder_id:string|null;shipment_id:string|null;client_id:string|null}>>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [documentType, setDocumentType] = useState('other');
  const [documentName, setDocumentName] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [operationSections, setOperationSections] = useState<string[]>([]);
  const [movingFile, setMovingFile] = useState<CloudflareFileManagerFile | null>(null);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState('');
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const initialFolderId = useRef(params.get('folderId') || '');
  const currentFolderIdRef = useRef(currentFolderId);
  useEffect(() => { currentFolderIdRef.current = currentFolderId; }, [currentFolderId]);

  const role = profile?.role || '';
  const canEdit = ['owner', 'admin', 'broker', 'accountant', 'warehouse'].includes(role);
  const canArchive = role === 'owner' || role === 'admin';
  const currentFolder = folders.find((folder) => folder.id === currentFolderId) || null;
  const parsedTags = useMemo(() => [...new Set(tagsText.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20), [tagsText]);
  const moveTargets = useMemo(() => folders.filter((folder) =>
    folder.id !== movingFile?.folder_id && folder.client_id === movingFile?.client_id && folder.shipment_id === movingFile?.shipment_id
  ), [folders, movingFile]);

  const loadFolders = useCallback(async () => {
    try {
      const result = await listCloudflareFileManagerFolders();
      setFolders(result.folders);
      const requested = currentFolderIdRef.current || initialFolderId.current;
      const validRequested = requested && result.folders.some((folder) => folder.id === requested);
      const nextId = validRequested ? requested : (result.folders.find((folder) => folder.folder_type === 'root')?.id || result.folders[0]?.id || '');
      currentFolderIdRef.current = nextId;
      setCurrentFolderId(nextId);
      setError('');
    } catch (reason) {
      setError(safeError(reason, 'دریافت پوشه‌های فایل‌منیجر از Cloudflare ناموفق بود.'));
      setFolders([]);
    } finally { setLoading(false); }
  }, []);

  const loadFiles = useCallback(async () => {
    if (!currentFolderId) { setFiles([]); return; }
    try {
      const result = await listCloudflareFileManagerFiles(currentFolderId, 200, 0, includeArchived);
      setFiles(result.items);
      setError('');
    } catch (reason) {
      setFiles([]);
      setError(safeError(reason, 'دریافت فایل‌های این پوشه از Cloudflare ناموفق بود.'));
    }
  }, [currentFolderId, includeArchived]);

  const refresh = async () => { setLoading(true); await loadFolders(); await loadFiles(); };

  useEffect(() => {
    void loadFolders();
    void getCloudflareFileManagerArchiveStatus().then(setArchiveStatus).catch(() => setArchiveStatus(null));
  }, [loadFolders]);

  useEffect(() => {
    if (currentFolderId) void loadFiles();
  }, [currentFolderId, includeArchived, loadFiles]);

  const selectFolder = (folder: CloudflareFileManagerFolder) => {
    currentFolderIdRef.current = folder.id;
    setCurrentFolderId(folder.id);
    setParams({ folderId: folder.id }, { replace: true });
    setSearchHits([]); setSearchText(''); setMessage(''); setError('');
  };

  const createFolder = async () => {
    if (!currentFolder || !canEdit) return;
    const name = window.prompt('نام پوشه جدید را وارد کنید:')?.trim();
    if (!name) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await createCloudflareFileManagerFolder({ parent_id: currentFolder.id, display_name: name });
      await loadFolders();
      currentFolderIdRef.current = result.folder.id;
      setCurrentFolderId(result.folder.id);
      setParams({ folderId: result.folder.id }, { replace: true });
      setMessage('پوشه در D1 ایجاد شد.');
    } catch (reason) { setError(safeError(reason, 'ایجاد پوشه انجام نشد.')); }
    finally { setBusy(false); }
  };

  const renameFolder = async (folder: CloudflareFileManagerFolder) => {
    if (!canEdit || folder.folder_type !== 'custom' || folder.is_system) return;
    const name = window.prompt('نام جدید پوشه:', folder.display_name)?.trim();
    if (!name || name === folder.display_name) return;
    setBusy(true); setError('');
    try { await renameCloudflareFileManagerFolder(folder.id, name); await loadFolders(); setMessage('نام پوشه به‌روزرسانی شد.'); }
    catch (reason) { setError(safeError(reason, 'تغییر نام پوشه انجام نشد.')); }
    finally { setBusy(false); }
  };

  const removeFolder = async (folder: CloudflareFileManagerFolder) => {
    if (!canArchive || folder.folder_type !== 'custom' || folder.is_system) return;
    if (!window.confirm('پوشه «' + folder.display_name + '» فقط در صورت خالی بودن حذف می‌شود. ادامه می‌دهید؟')) return;
    setBusy(true); setError('');
    try {
      await deleteCloudflareFileManagerFolder(folder.id);
      if (currentFolderId === folder.id) {
        const rootId = folders.find((item) => item.folder_type === 'root')?.id || '';
        currentFolderIdRef.current = rootId;
        setCurrentFolderId(rootId);
        setParams(rootId ? { folderId: rootId } : {}, { replace: true });
      }
      await loadFolders(); setMessage('پوشه خالی حذف شد.');
    } catch (reason) { setError(safeError(reason, 'حذف پوشه انجام نشد؛ فقط پوشه خالی قابل حذف است.')); }
    finally { setBusy(false); }
  };

  const runSearch = async () => {
    const query = searchText.trim();
    if (query.length < 2) { setError('برای جست‌وجو حداقل دو نویسه وارد کنید.'); return; }
    setSearching(true); setError('');
    try { const result = await searchCloudflareFileManager(query, 50); setSearchHits(result.items); }
    catch (reason) { setSearchHits([]); setError(safeError(reason, 'جست‌وجوی فایل‌منیجر ناموفق بود.')); }
    finally { setSearching(false); }
  };

  const openSearchHit = (hit: typeof searchHits[number]) => {
    const folderId = hit.entity_type === 'folder' ? hit.entity_id : hit.folder_id;
    const folder = folders.find((item) => item.id === folderId);
    if (folder) selectFolder(folder);
    else if (folderId) { currentFolderIdRef.current = folderId; setCurrentFolderId(folderId); setParams({ folderId }, { replace: true }); }
    setSearchHits([]);
  };

  const uploadPendingFiles = async () => {
    if (!currentFolder || !canEdit || !pendingFiles.length) return;
    if (!archiveStatus?.configured) { setError('مقصد آرشیو تلگرام در Worker به‌صورت یکتا تأیید نشده است؛ آپلود برای جلوگیری از ارسال به گروه اشتباه متوقف شد.'); return; }
    setBusy(true); setError(''); setMessage('');
    let uploaded = 0;
    try {
      for (const file of pendingFiles) {
        const name = pendingFiles.length === 1 && documentName.trim() ? documentName.trim() : file.name;
        const idempotencyKey = await createCloudflareFileManagerUploadIdempotencyKey(file, {
          folderId: currentFolder.id, ...(currentFolder.shipment_id ? { shipmentId: currentFolder.shipment_id } : {}),
          documentType, documentName: name, tags: parsedTags, operationSections,
        });
        await uploadCloudflareFileManagerFile(file, {
          folderId: currentFolder.id, ...(currentFolder.shipment_id ? { shipmentId: currentFolder.shipment_id } : {}),
          documentType, documentName: name, tags: parsedTags, operationSections, idempotencyKey,
        });
        uploaded += 1;
      }
      setPendingFiles([]); setDocumentName(''); setTagsText(''); setOperationSections([]);
      await loadFiles(); await loadFolders();
      setMessage(uploaded + ' فایل در آرشیو تلگرام ذخیره و فراداده آن در D1 ثبت شد.');
    } catch (reason) { setError(safeError(reason, 'آپلود کامل نشد. وضعیت آرشیو را پیش از تلاش مجدد بررسی کنید.')); await loadFiles(); }
    finally { setBusy(false); }
  };

  const downloadFile = async (file: CloudflareFileManagerFile) => {
    if (!file.file_asset_id) { setError('برای این فایل شناسه بازیابی تلگرام در D1 ثبت نشده است؛ بازیابی آن در حال انتقال است.'); return; }
    setBusy(true); setError('');
    try {
      const blob = await downloadCloudflareFileManagerFile(file.file_asset_id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = file.original_name; anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) { setError(safeError(reason, 'دریافت فایل از آرشیو تلگرام ناموفق بود.')); }
    finally { setBusy(false); }
  };

  const editFile = async (file: CloudflareFileManagerFile) => {
    if (!canEdit) return;
    const name = window.prompt('نام نمایشی سند:', displayName(file))?.trim();
    if (!name || name === displayName(file)) return;
    setBusy(true); setError('');
    try {
      await updateCloudflareFileManagerFile(file.id, { document_type: file.document_type, document_name: name, tags: file.tags, operation_sections: file.operation_sections });
      await loadFiles(); setMessage('نام نمایشی سند در D1 به‌روزرسانی شد.');
    } catch (reason) { setError(safeError(reason, 'ویرایش مشخصات سند انجام نشد.')); }
    finally { setBusy(false); }
  };

  const archiveFile = async (file: CloudflareFileManagerFile) => {
    if (!canArchive) return;
    if (!window.confirm('«' + displayName(file) + '» از فهرست فعال حذف و به بایگانی قابل بازیابی منتقل شود؟ فایل اصلی تلگرام حذف فیزیکی نمی‌شود.')) return;
    setBusy(true); setError('');
    try { await archiveCloudflareFileManagerFile(file.id); await loadFiles(); await loadFolders(); setMessage('سند از فهرست فعال بایگانی شد؛ نسخه اصلی در آرشیو باقی ماند.'); }
    catch (reason) { setError(safeError(reason, 'بایگانی سند انجام نشد.')); }
    finally { setBusy(false); }
  };

  const restoreFile = async (file: CloudflareFileManagerFile) => {
    if (!canArchive) return;
    setBusy(true); setError('');
    try { await restoreCloudflareFileManagerFile(file.id); await loadFiles(); await loadFolders(); setMessage('سند بازیابی شد و به فهرست فعال برگشت.'); }
    catch (reason) { setError(safeError(reason, 'بازیابی سند انجام نشد.')); }
    finally { setBusy(false); }
  };

  const confirmMoveFile = async () => {
    if (!movingFile || !moveTargetFolderId) return;
    setBusy(true); setError('');
    try {
      await moveCloudflareFileManagerFile(movingFile.id, moveTargetFolderId);
      setMovingFile(null); setMoveTargetFolderId(''); await loadFiles(); await loadFolders(); setMessage('سند به پوشه مقصد منتقل شد.');
    } catch (reason) { setError(safeError(reason, 'انتقال سند انجام نشد؛ مالکیت صاحب کالا و محموله باید یکسان باشد.')); }
    finally { setBusy(false); }
  };

  return (
    <main dir="rtl" className="min-h-screen p-4 md:p-6" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div><div className="text-xs app-muted">مدیریت یکپارچه اسناد</div><h1 className="mt-1 flex items-center gap-2 text-2xl font-black"><Folder size={24}/> فایل‌منیجر</h1><p className="mt-1 text-sm app-muted">فهرست، جست‌وجو، پوشه‌بندی، آپلود تلگرام، دانلود و بایگانی با فراداده D1</p></div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void refresh()} disabled={loading || busy} className="rounded-xl border app-border px-3 py-2 text-sm"><RefreshCw size={15} className="ml-1 inline"/>تازه‌سازی</button><Link to="/pdf-studio" className="rounded-xl border app-border px-3 py-2 text-sm">PDF Studio</Link></div>
        </header>
        <div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-xs app-muted">همگام‌سازی پوشه ویندوز، خروجی ZIP کامل سازمان، کپی شاخه و حذف فیزیکی فایل‌ها تا انتقال APIهای مربوطه غیرفعال‌اند. حذف از فهرست فعال به‌صورت بایگانی قابل بازیابی انجام می‌شود.</div>
        {error && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-600">{error}</div>}
        {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">{message}</div>}

        <section className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="rounded-2xl border app-border bg-[var(--surface)] p-3">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-black">پوشه‌ها</h2>{canEdit && currentFolder && <button type="button" onClick={() => void createFolder()} disabled={busy} className="rounded-lg border app-border p-2" title="ایجاد زیرپوشه"><FolderPlus size={16}/></button>}</div>
            {loading && <div className="p-5 text-center app-muted"><Loader2 size={18} className="mx-auto animate-spin"/></div>}
            <div className="max-h-[65vh] space-y-1 overflow-y-auto">
              {folders.map((folder) => (
                <div key={folder.id} className={'rounded-lg border ' + (currentFolderId === folder.id ? 'border-[var(--primary)] bg-[var(--surface-2)]' : 'border-transparent')}>
                  <button type="button" onClick={() => selectFolder(folder)} className="flex w-full items-center gap-2 px-2 py-2 text-right text-sm"><ChevronRight size={14} className="shrink-0 app-muted"/><span className="min-w-0 flex-1 truncate">{folder.display_name}</span><span className="text-[10px] app-muted">{folder.file_count || 0}</span></button>
                  {currentFolderId === folder.id && folder.folder_type === 'custom' && canEdit && <div className="flex justify-end gap-1 px-2 pb-2"><button type="button" onClick={() => void renameFolder(folder)} className="rounded border app-border p-1" title="تغییر نام"><Pencil size={13}/></button>{canArchive && <button type="button" onClick={() => void removeFolder(folder)} className="rounded border app-border p-1 text-red-500" title="حذف پوشه خالی"><Trash2 size={13}/></button>}</div>}
                </div>
              ))}
            </div>
          </aside>

          <section className="min-w-0 rounded-2xl border app-border bg-[var(--surface)]">
            <div className="border-b app-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><h2 className="truncate font-black">{currentFolder?.display_name || 'پوشه‌ای انتخاب نشده'}</h2><p className="mt-1 truncate text-xs app-muted">{currentFolder?.relative_path || currentFolder?.folder_type || ''}</p></div>{canArchive && <label className="flex items-center gap-2 text-xs app-muted"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)}/>نمایش بایگانی</label>}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] px-3"><Search size={16} className="app-muted"/><input value={searchText} onChange={(event) => setSearchText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void runSearch(); }} placeholder="جست‌وجوی نام سند، پوشه یا برچسب…" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"/></label>
                <button type="button" onClick={() => void runSearch()} disabled={searching} className="rounded-xl border app-border px-4 py-2 text-sm">{searching ? <Loader2 size={15} className="animate-spin"/> : 'جست‌وجو'}</button>
                {canEdit && currentFolder && !includeArchived && <button type="button" onClick={() => fileInput.current?.click()} disabled={busy || archiveStatus?.configured !== true} className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white disabled:opacity-40"><Upload size={15} className="ml-1 inline"/>آپلود فایل</button>}
                <input ref={fileInput} hidden type="file" multiple onChange={(event) => { setPendingFiles(Array.from(event.target.files || [])); event.currentTarget.value = ''; }}/>
              </div>
              {searchHits.length > 0 && <div className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-xl border app-border p-2">{searchHits.map((hit) => <button key={hit.entity_type + ':' + hit.entity_id} type="button" onClick={() => openSearchHit(hit)} className="flex w-full items-center gap-2 rounded-lg p-2 text-right hover:bg-[var(--surface-2)]"><Search size={14} className="app-muted"/><span className="min-w-0 flex-1 truncate text-sm">{hit.title}</span><span className="text-[10px] app-muted">{hit.entity_type === 'folder' ? 'پوشه' : 'سند'}</span></button>)}</div>}
            </div>

            {pendingFiles.length > 0 && <div className="border-b app-border bg-[var(--surface-2)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{pendingFiles.length} فایل انتخاب شده</b><button type="button" onClick={() => setPendingFiles([])} disabled={busy} className="text-xs app-muted underline">پاک‌کردن صف</button></div>
              {pendingFiles.length === 1 && <label className="mt-3 block text-xs"><span>نام نمایشی سند</span><input value={documentName} onChange={(event) => setDocumentName(event.target.value)} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface)] px-3 py-2 text-sm"/></label>}
              <div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs"><span>نوع سند</span><select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface)] px-3 py-2">{DOCUMENT_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-xs"><span>برچسب‌ها (با ویرگول)</span><input value={tagsText} onChange={(event) => setTagsText(event.target.value)} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface)] px-3 py-2"/></label></div>
              <div className="mt-3 flex flex-wrap gap-3">{OPERATION_SECTIONS.map(([value, label]) => <label key={value} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={operationSections.includes(value)} onChange={(event) => setOperationSections((current) => event.target.checked ? [...new Set([...current, value])] : current.filter((item) => item !== value))}/>{label}</label>)}</div>
              <button type="button" onClick={() => void uploadPendingFiles()} disabled={busy || !archiveStatus?.configured} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-bold text-white disabled:opacity-40">{busy ? <Loader2 size={16} className="animate-spin"/> : <Upload size={16}/>}ارسال به آرشیو تلگرام و ثبت در D1</button>
              <p className="mt-2 text-[11px] app-muted">سقف هر فایل ۲۰ مگابایت است. کلید یکتاسازی محتوا مانع ایجاد فایل تکراری در تلاش مجدد می‌شود.</p>
            </div>}

            <div className="divide-y app-border">
              {loading && <div className="p-8 text-center app-muted"><Loader2 size={20} className="mx-auto animate-spin"/>در حال دریافت فایل‌ها…</div>}
              {!loading && files.length === 0 && <div className="p-10 text-center text-sm app-muted">{includeArchived ? 'سند بایگانی‌شده‌ای در این پوشه نیست.' : 'در این پوشه سندی ثبت نشده است.'}</div>}
              {files.map((file) => <article key={file.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="rounded-xl bg-[var(--surface-2)] p-3"><FileText size={20}/></span>
                <div className="min-w-0 flex-1"><div className="break-words text-sm font-bold">{displayName(file)}</div><div className="mt-1 text-xs app-muted">{file.document_type} · {formatSize(file.size_bytes)} · {new Date(file.created_at).toLocaleDateString('fa-IR')}</div>{file.tags.length > 0 && <div className="mt-1 text-[11px] app-muted">{file.tags.join('، ')}</div>}{file.operation_sections.length > 0 && <div className="mt-1 text-[11px] app-muted">{file.operation_sections.map((section) => OPERATION_SECTIONS.find(([key]) => key === section)?.[1] || section).join('، ')}</div>}</div>
                <div className="flex flex-wrap gap-1">
                  {file.file_asset_id && !file.is_archived && <button type="button" onClick={() => void downloadFile(file)} disabled={busy} className="rounded-lg border app-border p-2" title="دانلود"><Download size={15}/></button>}
                  {!file.is_archived && canEdit && <button type="button" onClick={() => void editFile(file)} disabled={busy} className="rounded-lg border app-border p-2" title="ویرایش نام"><Pencil size={15}/></button>}
                  {!file.is_archived && canEdit && <button type="button" onClick={() => { setMovingFile(file); setMoveTargetFolderId(''); }} disabled={busy} className="rounded-lg border app-border p-2" title="انتقال"><MoveRight size={15}/></button>}
                  {!file.is_archived && canArchive && <button type="button" onClick={() => void archiveFile(file)} disabled={busy} className="rounded-lg border border-red-500/30 p-2 text-red-500" title="حذف از فهرست فعال"><Archive size={15}/></button>}
                  {file.is_archived && canArchive && <button type="button" onClick={() => void restoreFile(file)} disabled={busy} className="rounded-lg border border-emerald-500/30 p-2 text-emerald-600" title="بازیابی"><RotateCcw size={15}/></button>}
                </div>
              </article>)}
            </div>
          </section>
        </section>

        <CloudflareTransferNotice compact title="قابلیت‌های پیشرفته فایل‌منیجر" description="کپی کامل پوشه، همگام‌سازی مستقیم ویندوز، ZIP کامل سازمان و حذف فیزیکی فایل‌های تلگرام در حال انتقال به Cloudflare هستند." />

        {movingFile && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 p-4"><section dir="rtl" className="w-full max-w-md rounded-2xl border app-border bg-[var(--surface)] p-5 shadow-2xl">
          <div className="flex items-center justify-between"><h2 className="font-black">انتقال سند</h2><button type="button" onClick={() => setMovingFile(null)} className="rounded-lg border app-border p-2"><X size={16}/></button></div>
          <p className="mt-2 text-sm app-muted">{displayName(movingFile)}</p>
          <label className="mt-4 block text-xs"><span>پوشه مقصد (فقط همان صاحب کالا و محموله)</span><select value={moveTargetFolderId} onChange={(event) => setMoveTargetFolderId(event.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب پوشه</option>{moveTargets.map((folder) => <option key={folder.id} value={folder.id}>{folder.relative_path || folder.display_name}</option>)}</select></label>
          <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setMovingFile(null)} className="rounded-xl border app-border px-4 py-2 text-sm">انصراف</button><button type="button" onClick={() => void confirmMoveFile()} disabled={!moveTargetFolderId || busy} className="rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-bold text-white disabled:opacity-40">{busy ? <Loader2 size={15} className="animate-spin"/> : <Check size={15} className="inline ml-1"/>}انتقال</button></div>
        </section></div>}
      </div>
    </main>
  );
};
