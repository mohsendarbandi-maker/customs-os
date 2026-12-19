import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import {
  ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, Copy, ClipboardPaste,
  Download, Eye, FileText, Folder, FolderOpen, Loader2, MessageCircle,
  RefreshCw, Search, Upload, UploadCloud, X, HardDrive, Smartphone, ShieldCheck, Trash2,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { createAppFileTransfer, consumeAppFileTransfer } from '../lib/appFileTransfer';
import { useSearchParams } from 'react-router-dom';
import {
  listCloudflareFileManagerFolders,
  listCloudflareFileManagerFiles,
  createCloudflareFileManagerFolder,
  searchCloudflareFileManager,
  archiveCloudflareFileManagerFile,
  createCloudflareFileManagerUploadIdempotencyKey,
  downloadCloudflareFileManagerFile,
  getCloudflareFileManagerArchiveStatus,
  uploadCloudflareFileManagerFile,
  createCloudflareFileManagerDatabaseBackup,
  createCloudflareFileManagerContentSha256,
} from '../lib/cloudflareFileManager';
import { getSavedSyncDirectoryHandle, saveSyncDirectoryHandle, clearSavedSyncDirectoryHandle, requestSyncDirectoryPermission } from '../lib/fileManagerSync';
import { useAuth } from '../context/AuthContext';
import { getCachedPrivateFileBlob, FILE_ARCHIVE_MAX_BYTES } from '../lib/fileManager';
import { folderToneClass, getFolderSubtreeCounts, isCopyableFolder } from '../lib/fileManagerExplorer';
import { optimizeFileForUpload } from '../lib/clientFileOptimizer';
import { safeWindowsFileName } from '../lib/safeWindowsFileName';
import { FilePicker, type FilePickerHandle } from '../components/FilePicker';
import { FILE_MANAGER_UPLOAD_PICKER_ENABLED, FILE_MANAGER_DIRECTORY_PICKER_ENABLED, FILE_MANAGER_PORTABLE_ZIP_PICKER_ENABLED, FILE_MANAGER_PORTABLE_DIRECTORY_PICKER_ENABLED } from '../lib/pdfFeatureFlags';

type FolderRow = {
  id: string;
  parent_id: string | null;
  folder_key: string;
  folder_type: string;
  display_name: string;
  client_id: string | null;
  shipment_id: string | null;
  customs_office_id: string | null;
  is_system: boolean;
  created_at: string;
  relative_path?: string | null;
};
type FileRow = {
  id: string;
  folder_id: string;
  shipment_id: string | null;
  client_id: string | null;
  file_asset_id: string | null;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  external_message_id: string | null;
  document_type: string;
  tags: string[];
  metadata: Record<string, unknown>;
  shipment_document_id: string | null;
  customs_document_id: string | null;
  storage_path: string | null;
  operation_sections: string[];
  is_archived: boolean;
  created_at: string;
};
const CUSTOMS_FILE_OPERATION_SECTIONS = [
  ['evaluation','ارزیابی'],['expertise','کارشناسی و مجوزها'],['cashier','صندوق'],
  ['loading_permit','مجوز بارگیری'],['exit','درب خروج'],['port_charges','عوارض بندری'],
] as const;
const FILE_DOCUMENT_TYPES = [
  ['OTHER','سایر اسناد'],['BILL_OF_LADING','بارنامه'],['PROFORMA_INVOICE','پروفرما'],
  ['COMMERCIAL_INVOICE','فاکتور تجاری'],['PACKING_LIST','پکینگ لیست'],['DELIVERY_ORDER','ترخیصیه'],
  ['WAREHOUSE_RECEIPT','قبض انبار'],['IMPORT_LICENSE','مجوز ثبت سفارش'],['CERTIFICATE_OF_ORIGIN','گواهی مبدأ'],
  ['INSPECTION_CERTIFICATE','گواهی بازرسی'],['INSURANCE_POLICY','بیمه‌نامه'],['SATA_PAYMENT_DOC','مدرک ساتا'],
  ['TECHNICAL_SPEC_CATALOG','کاتالوگ فنی'],['POWER_OF_ATTORNEY','وکالت‌نامه'],['CUSTOMS_DECLARATION_PRINT','اظهارنامه گمرکی'],
] as const;
type PendingFileDraft={id:string;file:File;displayName:string;documentType:string;tags:string[];operationSections:string[]};
const createPendingFileDraft=(file:File):PendingFileDraft=>({id:crypto.randomUUID(),file,displayName:file.name,documentType:'OTHER',tags:[],operationSections:[]});

type SearchHit = {
  entity_type: string;
  entity_id: string;
  title: string;
  details: string | null;
  folder_id: string | null;
  shipment_id: string | null;
  client_id: string | null;
};

type WindowsSyncProgress = {
  percent: number;
  phase: string;
  currentItem: string;
  foldersCreated: number;
  downloaded: number;
  uploaded: number;
  identical: number;
  metadataWritten: number;
  bytesSaved: number;
  failed: number;
  conflicts: number;
  oversized: number;
};

const byteLabel = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'اندازه نامشخص';
  if (bytes < 1024) return `${bytes} بایت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} کیلوبایت`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} مگابایت`;
};
// Use the same Chromium-safe name mapping for every synced file and folder.
const windowsName = safeWindowsFileName;
const folderSlug = (value: string) =>
  value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 72) || crypto.randomUUID();

const roleCanModifyStructure = (role?: string | null) =>
  ['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'].includes(String(role || ''));

export const FileManagerPage: React.FC = () => {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const handledTransferIds = useRef(new Set<string>());
  const initialRoute = useRef({ folderId: params.get('folderId'), shipmentId: params.get('shipmentId') });
  const organizationId = profile?.organization_id || '';
  const role = profile?.role || '';
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState(params.get('folderId') || '');
  const [files, setFiles] = useState<FileRow[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFileDraft[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncDirectoryName, setSyncDirectoryName] = useState('');
  const [syncProgress, setSyncProgress] = useState<WindowsSyncProgress | null>(null);
  const [portableSyncOpen, setPortableSyncOpen] = useState(false);
  const portableDirectoryInput = useRef<HTMLInputElement | null>(null);
  const portableArchiveInput = useRef<HTMLInputElement | null>(null);
  const [smbAddress, setSmbAddress] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [tagInput, setTagInput] = useState('');
  const uploadTags = useMemo(() => [...new Set(tagInput.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20), [tagInput]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set());
  const [folderFileCounts, setFolderFileCounts] = useState<Record<string, number>>({});
  const [archiveDestinationStatus, setArchiveDestinationStatus] = useState<'checking'|'ready'|'unavailable'>('checking');
  const [cloudflareArchiveStatus, setCloudflareArchiveStatus] = useState<Awaited<ReturnType<typeof getCloudflareFileManagerArchiveStatus>> | null>(null);
  const [clipboardFolderId, setClipboardFolderId] = useState<string | null>(null);
  const [copyingFolder, setCopyingFolder] = useState(false);
  const folderCopyAvailable = false;
  const [preview, setPreview] = useState<{url:string; name:string; mime:string} | null>(null);
  const signedStorageUrlCache = useRef(new Map<string, { url: string; expiresAt: number }>());
  const directoryInput = useRef<HTMLInputElement | null>(null);
  const uploadPickerRef = useRef<FilePickerHandle | null>(null);
  const directoryPickerRef = useRef<FilePickerHandle | null>(null);
  const zipPickerRef = useRef<FilePickerHandle | null>(null);
  const portableDirectoryPickerRef = useRef<FilePickerHandle | null>(null);

  const currentFolder = useMemo(
    () => folders.find((folder) => folder.id === selectedFolderId) || null,
    [folders, selectedFolderId],
  );
  const childFolders = useMemo(
    () => folders.filter((folder) => folder.parent_id === selectedFolderId).sort((a, b) =>
      a.display_name.localeCompare(b.display_name, 'fa')),
    [folders, selectedFolderId],
  );
  const folderChildrenByParent = useMemo(() => {
    const index = new Map<string, FolderRow[]>();
    for (const folder of folders) {
      if (!folder.parent_id) continue;
      const list = index.get(folder.parent_id) || [];
      list.push(folder); index.set(folder.parent_id, list);
    }
    for (const list of index.values()) list.sort((a,b) => a.display_name.localeCompare(b.display_name,'fa'));
    return index;
  }, [folders]);
  const folderDescendantCounts = useMemo(() => getFolderSubtreeCounts(folders, folderFileCounts), [folders, folderFileCounts]);
  const breadcrumbs = useMemo(() => {
    const result: FolderRow[] = [];
    let cursor = currentFolder;
    let hops = 0;
    while (cursor && hops < 30) {
      result.unshift(cursor);
      cursor = cursor.parent_id ? folders.find((folder) => folder.id === cursor!.parent_id) || null : null;
      hops += 1;
    }
    return result;
  }, [currentFolder, folders]);

  const loadFolders = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError('');
    try {
      const result = await listCloudflareFileManagerFolders();
      const rows = [...result.folders].sort((a,b)=>a.display_name.localeCompare(b.display_name,'fa'));
      setFolders(rows);
      const counts: Record<string,number> = {};
      for (const folder of rows) counts[folder.id]=Number(folder.file_count||0);
      setFolderFileCounts(counts);
      const requestedFolder=initialRoute.current.folderId;
      const requestedShipment=initialRoute.current.shipmentId;
      const requested=rows.find(folder=>folder.id===requestedFolder)
        || rows.find(folder=>folder.shipment_id===requestedShipment&&folder.folder_type==='shipment')
        || rows.find(folder=>folder.parent_id===null&&folder.folder_key==='owners-root')
        || rows[0]||null;
      setSelectedFolderId(previous=>rows.some(folder=>folder.id===previous)?previous:requested?.id||'');
      if(requested){
        const expand=new Set<string>();let cursor:FolderRow|undefined=requested;let hops=0;
        while(cursor&&hops<30){if(rows.some(folder=>folder.parent_id===cursor!.id))expand.add(cursor.id);cursor=cursor.parent_id?rows.find(folder=>folder.id===cursor!.parent_id):undefined;hops++;}
        setExpandedFolders(old=>new Set([...old,...expand]));
      }
    } catch {
      setError('دریافت ساختار فایل‌منیجر از Cloudflare ناموفق بود. اتصال را بررسی و دوباره تلاش کنید.');
    } finally { setLoading(false); }
  }, [organizationId]); // Route parameters are used only to choose the initial folder.

  const loadFiles = useCallback(async (folderId: string) => {
    if(!organizationId||!folderId){setFiles([]);return;}
    const selected=folders.find(folder=>folder.id===folderId);
    if(selected?.folder_key==='knowledge-library'){
      setFiles([]);
      setError('محتوای دانشنامه و فایل‌های استخراج‌شده در حال انتقال به Cloudflare است.');
      return;
    }
    const result=await listCloudflareFileManagerFiles(folderId);
    setFiles(result.items);
  },[organizationId,folders]);

  useEffect(() => { void loadFolders(); }, [loadFolders]);
  const incomingTransferId = params.get('fileTransfer');
  useEffect(() => {
    if (!incomingTransferId || handledTransferIds.current.has(incomingTransferId)) return;
    handledTransferIds.current.add(incomingTransferId);
    void consumeAppFileTransfer(incomingTransferId, 'file-manager')
      .then((transferredFiles) => {
        setPendingFiles((previous) => [...previous, ...transferredFiles.map(createPendingFileDraft)]);
        setUploadPanelOpen(true);
        setMessage(transferredFiles.length + ' فایل از بخش دیگر دریافت شد. پوشه صاحب کالا یا محموله را انتخاب و سپس «ارسال به آرشیو تلگرام» را بزنید.');
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'دریافت فایل انتقالی ناموفق بود.'))
      .finally(() => {
        const next = new URLSearchParams(params);
        next.delete('fileTransfer');
        setParams(next, { replace: true });
      });
  }, [incomingTransferId, params, setParams]);
  useEffect(() => {
    if(!folders.length) return;
    const routeFolder=params.get('folderId');
    if(routeFolder&&folders.some(folder=>folder.id===routeFolder)&&routeFolder!==selectedFolderId)setSelectedFolderId(routeFolder);
  },[params,folders,selectedFolderId]);
  useEffect(() => {
    let cancelled=false;
    void getCloudflareFileManagerArchiveStatus().then(status=>{
      if(!cancelled){setCloudflareArchiveStatus(status);setArchiveDestinationStatus(status.configured?'ready':'unavailable');}
    }).catch(()=>{
      if(!cancelled){setCloudflareArchiveStatus(null);setArchiveDestinationStatus('unavailable');}
    });
    return ()=>{cancelled=true;};
  },[]);
  useEffect(() => {
    // Recursive folder copy remains disabled until its transactional D1 endpoint is available.
  },[]);
  useEffect(() => {
    if (!selectedFolderId) return;
    let cancelled = false;
    setLoading(true);
    void loadFiles(selectedFolderId).catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : 'دریافت فایل‌ها ناموفق بود.');
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedFolderId, loadFiles]);

  useEffect(() => {
    const term=query.trim();
    if(term.length<2){setHits([]);return;}
    let cancelled=false;
    const timer=window.setTimeout(async()=>{
      setLoading(true);setError('');
      try{const result=await searchCloudflareFileManager(term,50);if(!cancelled)setHits(result.items);}
      catch{if(!cancelled)setError('جست‌وجوی فایل‌منیجر در Cloudflare ناموفق بود.');}
      finally{if(!cancelled)setLoading(false);}
    },250);
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  },[query]);

  const chooseFolder = (folder:FolderRow) => {
    setSelectedFolderId(folder.id);
    setExpandedFolders(previous=>{const next=new Set(previous);next.add(folder.id);let c:FolderRow|undefined=folder;let n=0;while(c&&n<30){if(c.parent_id)next.add(c.parent_id);c=c.parent_id?folders.find(item=>item.id===c!.parent_id):undefined;n++;}return next;});
    setTreeOpen(false);setQuery('');setHits([]);setError('');setMessage('');
    const next=new URLSearchParams(params);next.set('folderId',folder.id);
    if(folder.shipment_id)next.set('shipmentId',folder.shipment_id);else next.delete('shipmentId');
    setParams(next);
  };

  const getUploadTarget = async () => {
    if (!currentFolder) throw new Error('ابتدا یک پوشه را انتخاب کنید.');
    if (!currentFolder.shipment_id) {
      if (currentFolder.client_id && ['client', 'custom'].includes(currentFolder.folder_type)) return currentFolder;
      throw new Error('برای آپلود، پرونده صاحب کالا یا محموله را انتخاب کنید.');
    }
    if (currentFolder.folder_type !== 'shipment') return currentFolder;
    const preferred = folders.find((folder) =>
      folder.parent_id === currentFolder.id && folder.folder_type === 'other');
    if (!preferred) throw new Error('زیرپوشه «سایر اسناد» محموله پیدا نشد؛ ساختار آرشیو را تازه‌سازی کنید.');
    return preferred;
  };

  const getOrCreateSubfolder = async (parent: FolderRow, name: string): Promise<FolderRow> => {
    const clean=windowsName(name);
    const key='custom:'+folderSlug(clean);
    const existing=folders.find(folder=>folder.parent_id===parent.id&&folder.folder_key===key);
    if(existing)return existing;
    try{
      const result=await createCloudflareFileManagerFolder({parent_id:parent.id,display_name:clean});
      const folder=result.folder;
      setFolders(previous=>previous.some(item=>item.id===folder.id)?previous:[...previous,folder]);
      return folder;
    }catch(reason){
      if(reason instanceof Error&&reason.message.includes('FOLDER_ALREADY_EXISTS')){
        const refreshed=await listCloudflareFileManagerFolders();
        setFolders(refreshed.folders);
        const raced=refreshed.folders.find(item=>item.parent_id===parent.id&&item.folder_key===key);
        if(raced)return raced;
      }
      throw new Error('ساخت زیرپوشه در Cloudflare انجام نشد؛ ساختار پوشه را تازه‌سازی کنید.');
    }
  };

  const archiveFiles = async () => {
    if(!pendingFiles.length)return;
    setUploading(true);setError('');setMessage('');
    let completed=0,attemptingFile='';
    setProgress('در حال بررسی مقصد آرشیو تلگرام…');
    try{
      const target=await getUploadTarget();
      const archiveStatus=await getCloudflareFileManagerArchiveStatus();
      if(!archiveStatus.configured)throw new Error('مقصد یکتای آرشیو تلگرام هنوز در Worker تأیید نشده است؛ آپلود برای جلوگیری از ارسال اشتباه متوقف شد.');
      const queue=[...pendingFiles];
      setProgress('مقصد آرشیو از طریق Worker آماده است؛ شناسه مقصد در مرورگر نمایش داده نمی‌شود.');
      for(const draft of queue){
        const file=draft.file;
        const displayName=windowsName(draft.displayName.trim()||file.name);
        attemptingFile=displayName;
        setProgress('در حال بهینه‌سازی فایل: '+displayName);
        const optimized=await optimizeFileForUpload(file);
        const fileToUpload=optimized.file;
        if(fileToUpload.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('فایل «'+displayName+'» پس از بهینه‌سازی هنوز بیشتر از ۲۰ مگابایت است.');
        const relativePath=(file as File&{webkitRelativePath?:string}).webkitRelativePath||'';
        const segments=relativePath.split('/').filter(Boolean).slice(0,-1);
        let parent=target;
        for(const segment of segments)parent=await getOrCreateSubfolder(parent,segment);
        const documentType=draft.documentType||(parent.shipment_id?parent.folder_type:'TECHNICAL_SPEC_CATALOG');
        const tags=[...new Set([...uploadTags,...draft.tags].map(tag=>tag.trim()).filter(Boolean))].slice(0,20);
        const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(fileToUpload,{
          folderId:parent.id,...(parent.shipment_id?{shipmentId:parent.shipment_id}:{}),
          documentType,documentName:displayName,tags,operationSections:draft.operationSections,
        });
        setProgress(optimized.optimized?'حجم فایل '+optimized.savedPercent+'٪ کاهش یافت؛ در حال ذخیره مستقل: '+displayName:'در حال ذخیره مستقل در تلگرام: '+displayName);
        await uploadCloudflareFileManagerFile(fileToUpload,{
          folderId:parent.id,...(parent.shipment_id?{shipmentId:parent.shipment_id}:{}),
          documentType,documentName:displayName,tags,operationSections:draft.operationSections,idempotencyKey,
        });
        completed++;
        setPendingFiles(previous=>previous.filter(item=>item.id!==draft.id));
        setProgress('فایل‌های ذخیره‌شده: '+completed+' از '+queue.length);
        if(relativePath)void relativePath;
      }
      await loadFolders();
      if(currentFolder?.folder_type==='shipment')setSelectedFolderId(target.id);
      await loadFiles(currentFolder?.folder_type==='shipment'?target.id:selectedFolderId);
      setMessage(completed+' فایل به‌صورت رکوردهای جداگانه در D1 و آرشیو تلگرام ذخیره شد؛ نام اصلی، نام نمایشی، نوع سند و برچسب‌ها ثبت شدند.');
    }catch{
      const reason='آپلود فایل در Cloudflare ناموفق بود؛ وضعیت آرشیو را بررسی کنید و سپس دوباره تلاش کنید.';
      setError(attemptingFile?'فایل «'+attemptingFile+'»: '+reason:reason);
      if(completed>0)setMessage(completed+' فایل ذخیره شد. فایل‌های باقی‌مانده در صف انتخاب‌شده باقی مانده‌اند.');
    }finally{setUploading(false);setProgress('');}
  };

  const createFolder = async () => {
    if (!currentFolder || !(currentFolder.shipment_id || (currentFolder.client_id && ['client', 'custom'].includes(currentFolder.folder_type))) || !roleCanModifyStructure(role)) {
      setError('ساخت زیرپوشه برای این کاربر مجاز نیست یا پوشه محموله انتخاب نشده است.');
      return;
    }
    if (!folderName.trim()) return;
    setCreatingFolder(true);
    setError('');
    try {
      const folder = await getOrCreateSubfolder(currentFolder, folderName.trim());
      setFolderName('');
      await loadFolders();
      setSelectedFolderId(folder.id);
      setMessage('زیرپوشه ایجاد شد.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ساخت شاخه ناموفق بود.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const saveBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = windowsName(name);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };


  const getFileBlob = async (file:FileRow):Promise<Blob>=>{
    const alias=typeof file.metadata?.copyAliasFileAssetId==='string'?file.metadata.copyAliasFileAssetId:'';
    const assetId=alias||file.file_asset_id;
    if(!assetId)throw new Error('نسخه باینری این سند هنوز در آرشیو Cloudflare/تلگرام قابل بازیابی نیست.');
    return getCachedPrivateFileBlob('telegram:'+organizationId+':'+assetId,()=>downloadCloudflareFileManagerFile(assetId));
  };
  const downloadFile=async(file:FileRow)=>{
    setError('');
    try{const blob=await getFileBlob(file);saveBlob(blob,file.original_name||'document.bin');}
    catch{setError('دریافت فایل از آرشیو Cloudflare ناموفق بود؛ وضعیت باینری فایل را بررسی کنید.');}
  };
  const previewDocument=async(file:FileRow)=>{
    const mime=(file.mime_type||'').toLowerCase();
    if(!(mime.startsWith('image/')||mime==='application/pdf'||mime==='text/plain')){setError('پیش‌نمایش این نوع فایل پشتیبانی نمی‌شود؛ از دانلود استفاده کنید.');return;}
    setError('');
    try{const blob=await getFileBlob(file);setPreview({url:URL.createObjectURL(blob),name:file.original_name||'document.bin',mime});}
    catch{setError('نمایش فایل از آرشیو Cloudflare ناموفق بود.');}
  };

  const archiveFileFromManager = async (file: FileRow) => {
    if (!['owner', 'admin'].includes(role)) {
      setError('بایگانی فایل فقط برای مدیران محیط مهاجرت فعال است.');
      return;
    }
    const name = typeof file.metadata?.documentName === 'string' ? file.metadata.documentName : file.original_name;
    if (!window.confirm(
      'این فایل از فهرست فعال فایل‌منیجر بایگانی می‌شود: ' + name +
      '\\n\\nنسخه اصلی تلگرام حذف نمی‌شود و برای بازیابی باقی می‌ماند. ادامه می‌دهید؟',
    )) return;
    setError('');
    setMessage('');
    try {
      await archiveCloudflareFileManagerFile(file.id);
      await loadFiles(selectedFolderId);
      await loadFolders();
      setMessage('فایل از فهرست فعال بایگانی شد؛ نسخه اصلی آرشیو تلگرام دست‌نخورده باقی ماند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'بایگانی فایل ناموفق بود.');
    }
  };

  const transferFileFromManager=async(file:FileRow,target:'chat'|'pdf-studio')=>{
    const mime=(file.mime_type||'').toLowerCase();
    if(target==='pdf-studio'&&!(mime==='application/pdf'||mime==='image/png'||mime==='image/jpeg'||/\.(pdf|png|jpe?g)$/i.test(file.original_name))){
      setError('PDF Studio فقط PDF و تصویرهای JPG یا PNG را می‌پذیرد.');return;
    }
    setError('');setMessage('در حال آماده‌سازی فایل برای انتقال…');
    try{
      const blob=await getFileBlob(file);
      const transferred=new File([blob],file.original_name||'document', {type:file.mime_type||blob.type||'application/octet-stream',lastModified:Date.now()});
      const transferId=await createAppFileTransfer([transferred],target);
      navigate(target==='pdf-studio'?'/pdf-studio?fileTransfer='+encodeURIComponent(transferId):'/chat?fileTransfer='+encodeURIComponent(transferId));
    }catch(e){setError(e instanceof Error?e.message:'انتقال فایل ناموفق بود.');setMessage('');}
  };
  const copyFileNameForTelegram=async(name:string)=>{
    try{await navigator.clipboard.writeText(name);setMessage('نام فایل کپی شد؛ آن را در گفت‌وگوی آرشیو تلگرام جست‌وجو کنید.');}
    catch{setError('کپی نام فایل پشتیبانی نمی‌شود؛ نام را دستی انتخاب کنید.');}
  };

  const beginCopyFolder=(_folder:FolderRow)=>{
    setError('کپی کامل شاخه در حال انتقال به Cloudflare است؛ تا آماده‌شدن API تراکنشی، ساختار و فایل‌ها کپی نمی‌شوند.');
  };
  const pasteCopiedFolder=async()=>{
    setCopyingFolder(false);
    setError('چسباندن و کپی کامل شاخه در حال انتقال به Cloudflare است.');
  };
  const normalizeSyncPath=(value:string)=>value.replace(/\\\\/g,'/').split('/').filter(Boolean)
    .filter(part=>!['darbandi commercial','customs os documents','صاحبان کالا'].includes(part.normalize('NFKC').toLocaleLowerCase('fa-IR')))
    .map(part=>part.normalize('NFKC').replace(/[ي]/g,'ی').replace(/[ك]/g,'ک').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).trim().toLocaleLowerCase('fa-IR'));
  const runWindowsSync=async(inputs:Array<{file:File;relativePath:string}>)=>{
    const queue=inputs.filter(item=>item.file.size>0&&!item.relativePath.split('/').some(part=>part==='..'));
    if(!queue.length){setError('هیچ فایل معتبری در پوشه انتخاب‌شده پیدا نشد.');return;}
    if(!['owner','admin'].includes(role)){setError('پشتیبان‌گیری و همگام‌سازی کامل فقط برای مدیر سامانه مجاز است.');return;}
    setSyncing(true);setSyncProgress(null);setError('');setMessage('');
    let uploaded=0,identical=0,failed=0,conflicts=0,oversized=0,bytesSaved=0;
    try{
      const [status,folderResult]=await Promise.all([getCloudflareFileManagerArchiveStatus(),listCloudflareFileManagerFolders()]);
      if(!status.configured)throw new Error('گروه آرشیو تلگرام یکتا و معتبر نیست؛ هیچ فایلی ارسال نشد.');
      setSyncProgress({percent:3,phase:'تهیه پشتیبان رمزگذاری‌شده D1 در تلگرام',currentItem:'',foldersCreated:0,downloaded:0,uploaded:0,identical:0,metadataWritten:0,bytesSaved:0,failed:0,conflicts:0,oversized:0});
      const backup=await createCloudflareFileManagerDatabaseBackup();
      setMessage('پشتیبان D1 در تلگرام تأیید شد: '+backup.backup.fileName+' · پیام '+backup.backup.telegramMessageId);
      const normalize=(value:string)=>normalizeSyncPath(value).join('/');
      const folders=folderResult.folders;
      const existingByFolder=new Map<string,typeof files>();
      for(const folder of folders){
        if(folder.folder_type==='knowledge-library')continue;
        const page=await listCloudflareFileManagerFiles(folder.id,100,0,false).catch(()=>({items:[],total:0,limit:100,offset:0}));
        existingByFolder.set(folder.id,page.items);
      }
      for(let i=0;i<queue.length;i++){
        const item=queue[i],parts=normalizeSyncPath(item.relativePath),folderPath=parts.slice(0,-1).join('/');
        const folder=folders.find(candidate=>normalize(candidate.relative_path||'')===folderPath);
        const pct=5+Math.round((i+1)/queue.length*95);
        if(item.file.size>20*1024*1024){oversized++;continue;}
        if(!folder){failed++;setSyncProgress({percent:pct,phase:'مسیر پوشه در D1 تطبیق نداشت',currentItem:item.relativePath,foldersCreated:0,downloaded:0,uploaded,identical,metadataWritten:0,bytesSaved,failed,conflicts,oversized});continue;}
        const folderFiles=existingByFolder.get(folder.id)||[];
        const same=folderFiles.filter(existing=>normalize(existing.original_name)===normalize(item.file.name));
        let identicalByContent=false;
        try{
          const localSha256=await createCloudflareFileManagerContentSha256(item.file);
          for(const existing of same){
            if(existing.size_bytes!==item.file.size||!existing.file_asset_id||!existing.external_message_id)continue;
            let archivedSha256=typeof existing.metadata?.contentSha256==='string'
              ? existing.metadata.contentSha256.toLowerCase() : '';
            if(!/^[a-f0-9]{64}$/.test(archivedSha256)){
              try{
                const archivedBlob=await downloadCloudflareFileManagerFile(existing.file_asset_id);
                archivedSha256=await createCloudflareFileManagerContentSha256(archivedBlob);
              }catch{
                // Missing/unavailable legacy binaries are never treated as identical.
                continue;
              }
            }
            if(archivedSha256===localSha256){identicalByContent=true;break;}
          }
          if(identicalByContent){identical++;continue;}
          if(same.length)conflicts++;
          const name=windowsName(item.file.name);
          const input={folderId:folder.id,...(folder.shipment_id?{shipmentId:folder.shipment_id}:{}),documentType:'OTHER',documentName:name,tags:['بازیابی از ویندوز'],operationSections:[] as string[]};
          const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(item.file,input);
          const receipt=await uploadCloudflareFileManagerFile(item.file,{...input,idempotencyKey});
          uploaded++;bytesSaved+=item.file.size;
          folderFiles.push({
            id:receipt.fileAssetId,folder_id:folder.id,shipment_id:folder.shipment_id,client_id:folder.client_id,
            file_asset_id:receipt.fileAssetId,original_name:name,mime_type:item.file.type||'application/octet-stream',
            size_bytes:item.file.size,external_message_id:receipt.externalMessageId,document_type:'OTHER',
            tags:['بازیابی از ویندوز'],metadata:{source:'cloudflare_worker_telegram_archive',contentSha256:localSha256},
            shipment_document_id:null,customs_document_id:null,storage_path:'telegram://'+receipt.fileAssetId,
            operation_sections:[],is_archived:false,created_at:new Date().toISOString(),
          });
          existingByFolder.set(folder.id,folderFiles);
        }catch{failed++;}
        setSyncProgress({percent:pct,phase:'همگام‌سازی فایل با تلگرام',currentItem:item.relativePath,foldersCreated:0,downloaded:0,uploaded,identical,metadataWritten:0,bytesSaved,failed,conflicts,oversized});
      }
      await loadFolders();
      if(selectedFolderId)await loadFiles(selectedFolderId);
      setMessage('پشتیبان رمزگذاری‌شده D1 در تلگرام ثبت شد. فایل‌های ارسال‌شده: '+uploaded+'؛ تکراری: '+identical+'؛ تعارض نام: '+conflicts+'؛ بزرگ‌تر از ۲۰ مگابایت: '+oversized+'؛ خطا/مسیر نامنطبق: '+failed+'؛ حجم: '+byteLabel(bytesSaved));
      if(failed||conflicts||oversized)setError('همگام‌سازی کامل نبود. موارد ناموفق، بزرگ یا دارای تعارض را بررسی کنید؛ هیچ فایل قبلی حذف یا بازنویسی نشد.');
    }catch(reason){setError(reason instanceof Error?reason.message:'پشتیبان‌گیری یا همگام‌سازی انجام نشد. هیچ فایلی ارسال نشد.');}
    finally{setSyncing(false);}
  };
  const exportPortableSyncArchive=async()=>{setError('خروجی ZIP مستقل فعلاً فعال نیست؛ آرشیو اصلی فایل‌ها در تلگرام نگهداری می‌شود.');};
  const importPortableSyncEntries=async(inputs:Array<{file:File;relativePath:string}>)=>{setPortableSyncOpen(true);await runWindowsSync(inputs);};
  const importPortableZip=async(file:File)=>{
    try{
      const archive=unzipSync(new Uint8Array(await file.arrayBuffer()));
      const inputs=Object.entries(archive).filter(([name,bytes])=>!name.endsWith('/')&&bytes.byteLength>0)
        .map(([relativePath,bytes])=>({file:new File([bytes],relativePath.split('/').pop()||'document.bin',{type:'application/octet-stream'}),relativePath}));
      await runWindowsSync(inputs);
    }catch(reason){setError(reason instanceof Error?reason.message:'خواندن ZIP ناموفق بود.');}
  };
  const chooseSyncDirectory=async()=>{
    const picker=(window as Window&{showDirectoryPicker?:(options?:unknown)=>Promise<any>}).showDirectoryPicker;
    if(typeof picker!=='function'){setPortableSyncOpen(true);portableDirectoryInput.current?.click();return;}
    try{const handle=await picker({mode:'read'});await saveSyncDirectoryHandle(handle);setSyncDirectoryName(handle.name||'');setMessage('پوشه ویندوز متصل شد. برای همگام‌سازی دکمه را بزنید.');setError('');}
    catch(reason){if(!(reason instanceof Error&&reason.name==='AbortError'))setError('انتخاب پوشه ویندوز ناموفق بود.');}
  };
  const forgetSyncDirectory=async()=>{await clearSavedSyncDirectoryHandle().catch(()=>undefined);setSyncDirectoryName('');setMessage('اتصال پوشه محلی قطع شد.');};
  const copySmbAddress=async()=>{setError('SMB از داخل مرورگر قابل همگام‌سازی خودکار نیست؛ از انتخاب پوشه Windows استفاده کنید.');};
  const syncWindowsFolder=async()=>{
    const handle=await getSavedSyncDirectoryHandle().catch(()=>null);
    if(!handle){setPortableSyncOpen(true);portableDirectoryInput.current?.click();return;}
    try{
      const permission=await handle.queryPermission?.({mode:'read'});
      if(permission!=='granted'&&await handle.requestPermission?.({mode:'read'})!=='granted'){setError('اجازه خواندن پوشه ویندوز تأیید نشد.');return;}
      const inputs:Array<{file:File;relativePath:string}>=[];
      const walk=async(directory:any,prefix:string):Promise<void>=>{
        for await(const [name,entry] of directory.entries()){
          const path=prefix?prefix+'/'+name:name;
          if(entry.kind==='directory')await walk(entry,path);
          else if(entry.kind==='file'&&!['desktop.ini','thumbs.db'].includes(name.toLowerCase())){
            const file=await entry.getFile();if(file.size)inputs.push({file,relativePath:path});
          }
        }
      };
      await walk(handle,'');
      await runWindowsSync(inputs);
    }catch(reason){setError(reason instanceof Error?reason.message:'خواندن پوشه ویندوز ناموفق بود.');}
  };

  const openHit = (hit: SearchHit) => {
    const folder = hit.folder_id ? folders.find((item) => item.id === hit.folder_id) : null;
    const fallback = hit.shipment_id
      ? folders.find((item) => item.shipment_id === hit.shipment_id && item.folder_type === 'shipment')
      : hit.client_id ? folders.find((item) => item.client_id === hit.client_id && item.folder_type === 'client') : null;
    if (folder || fallback) chooseFolder((folder || fallback)!);
    else setError('برای این نتیجه هنوز پوشه مرتبط ثبت نشده است.');
  };

  const toggleFolderExpansion=(id:string)=>setExpandedFolders(previous=>{const next=new Set(previous);if(next.has(id))next.delete(id);else next.add(id);return next;});
  const renderFolderNode=(folder:FolderRow,depth=0):React.ReactNode=>{
    const children=folderChildrenByParent.get(folder.id)||[],expanded=expandedFolders.has(folder.id),count=folderDescendantCounts[folder.id]||0,selected=selectedFolderId===folder.id;
    return <div key={folder.id} className="select-none">
      <div className={'flex items-start gap-1 rounded-lg '+(selected?'bg-[var(--primary)]/10':'hover:bg-[var(--surface-2)]')} style={{paddingInlineStart:Math.min(depth,4)*8}}>
        <button type="button" onClick={()=>toggleFolderExpansion(folder.id)} disabled={!children.length} aria-expanded={expanded} aria-label={expanded?'بستن زیرپوشه‌ها':'بازکردن زیرپوشه‌ها'} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md app-muted disabled:opacity-20">{children.length?(expanded?<ChevronDown size={14}/>:<ChevronLeft size={14}/>):<span className="h-1 w-1 rounded-full bg-[var(--border)]"/>}</button>
        <button type="button" onClick={()=>chooseFolder(folder)} title={folder.display_name} className={'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-right text-sm '+(selected?'font-bold text-[var(--primary)]':'')}>
          <span className={'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border '+folderToneClass(folder.folder_type)}>{count>0?<FolderOpen size={16}/>:<Folder size={16}/>}</span>
          <span className="min-w-0 flex-1 whitespace-normal break-words leading-5">{folder.display_name}</span>{count>0&&<span className="mt-0.5 shrink-0 rounded-full bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px]">{count}</span>}
        </button>
      </div>
      {expanded&&children.map(child=>renderFolderNode(child,depth+1))}
    </div>;
  };
  const uploadEnabled = Boolean(currentFolder && (currentFolder.shipment_id || (currentFolder.client_id && ['client', 'custom'].includes(currentFolder.folder_type))));
  const canUploadFiles = uploadEnabled && cloudflareArchiveStatus?.configured === true;
  const directoryProps = { webkitdirectory: '', directory: '' } as any;

  return <main dir="rtl" className="mobile-app-page file-manager-page fm-fullscreen-page" style={{ color: 'var(--text)' }}>
    <div className="fm-page-inner">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-[var(--primary)]/10 p-3 text-[var(--primary)]"><FolderOpen size={24} /></div>
          <div>
            <div className="hidden text-xs app-muted sm:block">CUSTOMS OS · DOCUMENTS</div>
            <h1 className="text-xl sm:text-2xl font-black">مدیریت فایل</h1>
          </div>
        </div>
        <div className="file-manager-page-actions flex flex-wrap gap-2">
          <Link to="/operations" className="rounded-xl border app-border px-2.5 sm:px-3 py-2 text-xs sm:text-sm"><ArrowRight size={15} className="ml-1 inline" />عملیات</Link>
          {!true&&<Link to="/settings/messengers" className="rounded-xl border app-border px-2.5 sm:px-3 py-2 text-xs sm:text-sm">تنظیم آرشیو</Link>}
          <Link to="/share-import" className="rounded-xl border border-[var(--primary)]/40 bg-[var(--primary)]/10 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-bold text-[var(--primary)]">دریافت از Share</Link>
          <button type="button" onClick={() => { void loadFolders(); if (selectedFolderId) void loadFiles(selectedFolderId); }} disabled={loading} className="rounded-xl border app-border px-2.5 sm:px-3 py-2 text-xs sm:text-sm disabled:opacity-50"><RefreshCw size={15} className="ml-1 inline" />تازه‌سازی</button>
        </div>
      </header>

      <section className="file-manager-flat-panel file-manager-archive-status flex flex-wrap items-center justify-between gap-2 px-1 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600"><MessageCircle size={18}/></span>
          <div className="min-w-0">
            <div className="text-sm font-bold">آرشیو تلگرام: {archiveDestinationStatus==='checking'?'در حال بررسی…':cloudflareArchiveStatus?.configured?'مقصد D1 تأیید شد ('+cloudflareArchiveStatus.sourceRecords+' رکورد منبع)':'مقصد D1 هنوز قابل‌تأیید نیست'}</div>
          </div>
        </div>
        {!true&&['owner','admin'].includes(role)&&<Link to="/settings/messengers" className="shrink-0 rounded-lg border app-border px-3 py-2 text-xs">تنظیم مقصد</Link>}
        {archiveDestinationStatus==='unavailable'&&<span className="text-xs text-amber-600">مقصد فعال پیدا نشد</span>}
      </section>
      {<div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3 text-xs leading-6">
        <b className="block">فایل‌منیجر محیط مهاجرت</b>
        <span>فراداده در D1 و باینری فایل‌ها در تلگرام ذخیره می‌شود. پشتیبان D1 پیش از همگام‌سازی به‌صورت رمزگذاری‌شده در همان گروه تلگرام ثبت می‌شود.</span>
        {cloudflareArchiveStatus&&!cloudflareArchiveStatus.configured&&<span className="mt-1 block text-amber-700 dark:text-amber-300">مقصد Telegram از رکوردهای مهاجرت‌شده به‌صورت یکتا تأیید نشده است؛ ارسال فایل متوقف می‌ماند.</span>}
      </div>}
      <details hidden={true} className="file-manager-archive-help text-xs app-muted"><summary>دربارهٔ اسناد قدیمی</summary><p>اسناد قدیمی به‌صورت خودکار به تلگرام منتقل نمی‌شوند. فایل‌های جدیدی که از مسیر آرشیو آپلود شوند در گفت‌وگوی تلگرام ثبت می‌شوند.</p></details>

<details className="file-manager-sync-dropdown group border-b app-border py-2"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden"><span className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600"><HardDrive size={20}/></span><span className="min-w-0"><span className="block text-sm font-black">همگام‌سازی و دریافت نسخهٔ پشتیبان</span><span className="mt-0.5 block text-xs app-muted">{syncDirectoryName ? `مسیر متصل: ${syncDirectoryName}` : "برای نمایش گزینه‌های همگام‌سازی انتخاب کنید"}</span></span></span><span className="flex shrink-0 items-center gap-2 text-xs font-bold text-[var(--primary)]"><span>نمایش گزینه‌ها</span><ChevronDown size={17} className="transition-transform group-open:rotate-180"/></span></summary><section className="grid gap-3 pt-3">
        <div className="relative overflow-hidden rounded-2xl border border-sky-500/25 bg-gradient-to-br from-sky-500/10 via-[var(--surface)] to-cyan-500/5 p-4 shadow-sm sm:p-5">
          <div className="pointer-events-none absolute -left-8 -top-8 h-36 w-36 rounded-full bg-sky-500/10 blur-2xl"/>
          <div className="relative flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-500/20 bg-sky-500/10 text-sky-600"><HardDrive size={24}/></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold tracking-wide text-sky-700 dark:text-sky-300">ONE-CLICK COMPANY SYNC</div>
              <h2 className="mt-1 text-base font-black sm:text-lg">همگام‌سازی ویندوز و پشتیبان D1</h2>
              <p className="mt-1 text-xs leading-6 app-muted">پیش از ارسال هر فایل، نسخه رمزگذاری‌شده D1 در گروه آرشیو تلگرام ذخیره و تأیید می‌شود. فایل‌های اصلی نیز مستقیم به تلگرام می‌روند؛ فضای فایل Cloudflare مصرف نمی‌شود.</p>
            </div>
          </div>
          <div className="relative mt-4 flex flex-wrap items-center gap-2 rounded-xl border app-border bg-[var(--surface)]/80 p-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600"><ShieldCheck size={17}/></span>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] app-muted">محل ذخیره متصل</div>
              <div className="truncate text-xs font-bold">{syncDirectoryName ? syncDirectoryName + ' / Darbandi Commercial' : (typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker !== 'function') ? 'روش سازگار مرورگر: انتخاب پوشه یا ZIP و ذخیره در Files' : 'هنوز انتخاب نشده؛ بار اول یک پوشه انتخاب می‌کنید'}</div>
            </div>
            {syncDirectoryName && <button type="button" onClick={()=>void forgetSyncDirectory()} className="shrink-0 rounded-lg border app-border px-2.5 py-2 text-[10px]">قطع اتصال</button>}
          </div>
          <div className="relative mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={()=>void syncWindowsFolder()} disabled={syncing||uploading||loading}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-black text-white shadow-lg shadow-sky-900/10 transition hover:brightness-110 disabled:opacity-50">
              {syncing?<Loader2 size={17} className="animate-spin"/>:<RefreshCw size={17}/>}
              {syncing?'در حال همگام‌سازی فایل‌ها…':syncDirectoryName?'همگام‌سازی پوشه ویندوز':'همگام‌سازی پوشه ویندوز'}
            </button>
            <button type="button" onClick={()=>void chooseSyncDirectory()} disabled={syncing}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border app-border bg-[var(--surface)] px-3 py-2 text-xs font-bold disabled:opacity-50">
              <FolderOpen size={15}/>تغییر محل پوشه
            </button>
          </div>
          <p className="relative mt-2 text-[10px] leading-5 app-muted">فایل‌های تکراری شناسایی می‌شوند؛ فایل موجود بازنویسی یا حذف نمی‌شود. فایل‌های بیش از ۲۰ مگابایت و مسیرهای نامنطبق در گزارش خطا می‌آیند.</p>
          {portableSyncOpen && <div className="relative mt-3 space-y-3 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3">
            <div>
              <div className="text-sm font-black">همگام‌سازی سازگار با Safari، Firefox و موبایل</div>
              <p className="mt-1 text-xs leading-5 app-muted">پوشه اصلی «Darbandi Commercial» یا «صاحبان کالا» را انتخاب کنید؛ در صورت داشتن نسخه قبلی، ZIP را از Files وارد کنید. پس از مقایسه و ارسال فایل‌های جدید، نسخه تازه ZIP از کل آرشیو و اطلاعات سازمان آماده دانلود می‌شود.</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button type="button" onClick={()=>FILE_MANAGER_PORTABLE_DIRECTORY_PICKER_ENABLED ? portableDirectoryPickerRef.current?.open() : portableDirectoryInput.current?.click()} disabled={syncing||uploading}
                className="flex min-h-10 items-center justify-center gap-2 rounded-lg border app-border bg-[var(--surface)] px-3 py-2 text-xs font-bold disabled:opacity-50">
                <FolderOpen size={15}/>انتخاب پوشه ویندوز
              </button>
              <button type="button" onClick={()=>FILE_MANAGER_PORTABLE_ZIP_PICKER_ENABLED ? zipPickerRef.current?.open() : portableArchiveInput.current?.click()} disabled={syncing||uploading}
                className="flex min-h-10 items-center justify-center gap-2 rounded-lg border app-border bg-[var(--surface)] px-3 py-2 text-xs font-bold disabled:opacity-50">
                <Upload size={15}/>بازیابی از ZIP
              </button>
              <button type="button" onClick={()=>void exportPortableSyncArchive()} disabled={true}
                className="flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-black text-white disabled:opacity-50 sm:col-span-2">
                <Download size={15}/>خروجی ZIP مستقل (غیرفعال)
              </button>
            </div>
            {FILE_MANAGER_PORTABLE_DIRECTORY_PICKER_ENABLED ? (
  <FilePicker ref={portableDirectoryPickerRef} kind="directory" multiple allowPageSelection={false} disabled={syncing||uploading} onFilesSelected={(picked) => {
    if(picked.length) void importPortableSyncEntries(picked.map(file=>({
      file,
      relativePath:(file as File & {webkitRelativePath?:string}).webkitRelativePath||file.name,
    })));
  }}/>
) : (
<input ref={portableDirectoryInput} {...directoryProps} type="file" multiple className="hidden" disabled={syncing||uploading}
              onChange={event=>{
                const picked=Array.from(event.currentTarget.files||[]);
                if(picked.length) void importPortableSyncEntries(picked.map(file=>({
                  file,
                  relativePath:(file as File & {webkitRelativePath?:string}).webkitRelativePath||file.name,
                })));
                event.currentTarget.value='';
              }}/>
)}
            {FILE_MANAGER_PORTABLE_ZIP_PICKER_ENABLED ? (
              <FilePicker ref={zipPickerRef} kind="zip" accept=".zip,application/zip,application/x-zip-compressed" multiple={false} allowPageSelection={false} disabled={syncing||uploading} onFilesSelected={(picked) => {if(picked[0])void importPortableZip(picked[0]);}}/>
            ) : (
              <input ref={portableArchiveInput} type="file" accept=".zip,application/zip,application/x-zip-compressed" className="hidden" disabled={syncing||uploading}
                onChange={event=>{
                  const picked=event.currentTarget.files?.[0];
                  if(picked) void importPortableZip(picked);
                  event.currentTarget.value='';
                }}/>
            )}
            <div className="text-[10px] leading-5 app-muted">Safari آیفون از iOS 18.4 به بعد انتخاب پوشه را پشتیبانی می‌کند؛ در نسخه‌های قدیمی‌تر ZIP را از Files انتخاب کنید. مرورگر اجازه ذخیره بی‌واسطه در هر پوشه دلخواه را نمی‌دهد. ارسال فایل جدید به آرشیو تلگرام فعلی حداکثر ۲۰ مگابایت برای هر فایل است؛ فایل‌های بزرگ‌تر موجود با نسخه Storage در خروجی ZIP دریافت می‌شوند.</div>
          </div>}
        </div>

        <div className="hidden">
          <div className="flex items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600"><Smartphone size={24}/></span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold tracking-wide text-emerald-700 dark:text-emerald-300">APPLE FILES · SMB</div>
              <h2 className="mt-1 text-base font-black">اتصال آیفون به پوشه شرکت</h2>
              <p className="mt-1 text-xs leading-6 app-muted">یک‌بار اشتراک‌گذاری امن SMB را روی ویندوز فعال کنید؛ سپس آیفون با IP کامپیوتر و حساب اختصاصی وارد پوشه می‌شود.</p>
            </div>
          </div>
          <a href="/setup-iphone-files-share.ps1" download="Darbandi-Commercial-iPhone-SMB.ps1"
            className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <Download size={15}/>دانلود راه‌انداز امن ویندوز (PowerShell)
          </a>
          <label className="mt-3 block">
            <span className="mb-1.5 block text-xs font-bold">IP کامپیوتر شرکت</span>
            <div className="flex gap-2">
              <input value={smbAddress} onChange={event=>setSmbAddress(event.target.value)} placeholder="مثلاً 192.168.1.20" inputMode="decimal" dir="ltr"
                className="min-w-0 flex-1 rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--primary)]"/>
              <button type="button" onClick={()=>void copySmbAddress()} disabled={!smbAddress.trim()}
                className="shrink-0 rounded-xl bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-40">کپی آدرس</button>
            </div>
          </label>
          <div className="mt-3 rounded-xl bg-[var(--surface-2)] p-3 text-[11px] leading-6">
            <div className="font-bold">مراحل اتصال در آیفون</div>
            <ol className="mr-4 mt-1 list-decimal space-y-0.5 app-muted">
              <li>اسکریپت دانلودشده را در ویندوز با Run as administrator اجرا کنید.</li>
              <li>در Files آیفون: Browse ← سه‌نقطه ← Connect to Server.</li>
              <li>آدرس smb://IP را وارد و Registered User را انتخاب کنید.</li>
              <li>نام کاربری COMPUTERNAME\DarbandiFiles و رمز ساخته‌شده را وارد کنید.</li>
            </ol>
          </div>
          <div className="mt-2 flex items-start gap-2 text-[10px] leading-5 text-amber-700 dark:text-amber-300">
            <ShieldCheck size={14} className="mt-0.5 shrink-0"/>
            <span>فقط شبکه داخلی یا VPN امن؛ پورت 445 را روی مودم به اینترنت باز نکنید. آیفون و ویندوز باید به یک شبکه دسترسی داشته باشند.</span>
          </div>
        </div>
      </section></details>

      <section className="file-manager-flat-panel fm-search-panel">
        <label className="relative block">
          <Search size={18} className="absolute right-3 top-3.5 app-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی صاحب کالا، محموله یا سند…" className="w-full rounded-xl border app-border bg-[var(--surface-2)] py-3 pr-10 pl-3 outline-none focus:border-[var(--primary)]" />
        </label>
        {query.trim().length >= 2 && <div className="mt-3 space-y-1">
          <div className="px-1 text-xs app-muted">{loading ? 'در حال جست‌وجو…' : `${hits.length} نتیجه`}</div>
          {hits.map((hit) => <button type="button" key={hit.entity_type + hit.entity_id} onClick={() => openHit(hit)} className="flex w-full items-start justify-between gap-3 rounded-xl border app-border p-3 text-right hover:bg-[var(--surface-2)]">
            <span className="min-w-0"><span className="block truncate font-bold">{hit.title}</span><span className="mt-1 block text-xs app-muted">{hit.details || hit.entity_type}</span></span>
            <span className="shrink-0 rounded-lg bg-[var(--surface-2)] px-2 py-1 text-[10px]">{({ client: 'صاحب کالا', shipment: 'محموله', vessel: 'کشتی', declaration: 'اظهارنامه', folder: 'شاخه', file: 'سند', document: 'سند', customs_document: 'سند گمرکی' } as Record<string, string>)[hit.entity_type] || hit.entity_type}</span>
          </button>)}
          {!loading && hits.length === 0 && <div className="p-4 text-center text-sm app-muted">نتیجه‌ای برای این عبارت پیدا نشد.</div>}
        </div>}
      </section>

      {error && <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm"><X size={17} className="mt-0.5 shrink-0 text-red-500" /><span>{error}</span></div>}
      {message && <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-500" /><span>{message}</span></div>}
      {progress && <div className="flex items-center gap-2 rounded-xl border app-border p-3 text-sm app-muted"><Loader2 size={16} className="animate-spin" />{progress}</div>}
      {syncProgress && <section className="rounded-xl border app-border bg-[var(--surface)] p-3 sm:p-4" aria-label="پیشرفت همگام‌سازی">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-black">{syncProgress.phase}</div>
            <div className="mt-1 break-all text-[10px] app-muted">{syncProgress.currentItem}</div>
          </div>
          <div className="shrink-0 text-xl font-black tabular-nums">{syncProgress.percent}٪</div>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={syncProgress.percent} aria-label="درصد پیشرفت ذخیره‌سازی">
          <div className="h-full rounded-full bg-[var(--primary)] transition-all duration-300" style={{ width: syncProgress.percent + '%' }} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b>{syncProgress.foldersCreated}</b><div className="app-muted">شاخه آماده</div></div>
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b>{syncProgress.downloaded}</b><div className="app-muted">فایل ذخیره‌شده</div></div>
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b>{syncProgress.uploaded}</b><div className="app-muted">فایل ارسال‌شده</div></div>
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b>{syncProgress.metadataWritten}</b><div className="app-muted">فایل اطلاعاتی</div></div>
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b>{byteLabel(syncProgress.bytesSaved)}</b><div className="app-muted">حجم ذخیره‌شده</div></div>
          <div className="rounded-lg bg-[var(--surface-2)] p-2"><b className={syncProgress.failed ? 'text-red-500' : ''}>{syncProgress.failed}</b><div className="app-muted">ناموفق</div></div>
        </div>
      </section>}

      <section className="fm-workspace-layout">
        {treeOpen&&<button type="button" aria-label="بستن ساختار آرشیو" onClick={()=>setTreeOpen(false)} className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px] lg:hidden" />}
        <aside className={'fm-folder-sidebar '+(treeOpen?'is-open fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.5rem)] bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-50 flex flex-col overflow-hidden':'hidden lg:flex')}>
          <div className="mb-2 flex shrink-0 items-center justify-between gap-2 px-1"><h2 className="font-black">ساختار آرشیو</h2><div className="flex items-center gap-2"><span className="text-xs app-muted">{folders.length} شاخه</span><button type="button" onClick={()=>setTreeOpen(false)} className="rounded-lg border app-border p-2 lg:hidden" aria-label="بستن فهرست"><X size={16}/></button></div></div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-0.5 lg:flex-none lg:overflow-visible">{folders.filter(folder=>folder.parent_id===null).map(root=>renderFolderNode(root))}
            {!folders.length&&<div className="p-5 text-center text-sm app-muted">ساختار آرشیو هنوز بارگذاری نشده است.</div>}
          </div>
          
        </aside>
        <section className="fm-files-panel">
          <div className="shrink-0 border-b app-border p-3 md:p-4">
            <div className="mb-3 flex min-w-0 items-center gap-2">
              <button type="button" onClick={()=>setTreeOpen(v=>!v)} className="shrink-0 rounded-lg border app-border px-2.5 py-2 text-xs lg:hidden">{treeOpen?'بستن فهرست':'ساختار آرشیو'}</button>
              <nav aria-label="مسیر آرشیو" className="file-manager-breadcrumbs flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-xl border app-border bg-[var(--surface-2)] px-2.5 py-2 text-xs">
                <FolderOpen size={14} className="shrink-0 text-[var(--primary)]"/>
                {breadcrumbs.length === 0 && <span className="min-w-0 truncate font-semibold">فایل‌منیجر</span>}
                {breadcrumbs.map((crumb,i)=><React.Fragment key={crumb.id}>
                  {i>0&&<ChevronLeft size={13} className="shrink-0 app-muted"/>}
                  <button type="button" onClick={()=>chooseFolder(crumb)} title={crumb.display_name}
                    className={i===breadcrumbs.length-1?'min-w-0 flex-1 truncate rounded-lg bg-[var(--primary)]/10 px-2 py-1 font-bold text-[var(--primary)]':'max-w-24 shrink truncate rounded-md px-1 py-1 hover:bg-[var(--surface)] hover:text-[var(--primary)]'}>
                    {crumb.display_name}
                  </button>
                </React.Fragment>)}
              </nav>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1"><h2 className="truncate text-base sm:text-lg font-black">{currentFolder?.display_name||'فایل‌منیجر'}</h2></div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={()=>setUploadPanelOpen(v=>!v)} disabled={!currentFolder||(true&&cloudflareArchiveStatus?.configured!==true)} title={true&&!cloudflareArchiveStatus?.configured?'مقصد آرشیو D1 هنوز تأیید نشده است':uploadEnabled?'آپلود و آرشیو در تلگرام':'برای آپلود، پرونده صاحب کالا یا محموله را انتخاب کنید'} className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white disabled:opacity-50"><UploadCloud size={14} className="ml-1 inline"/>{uploadPanelOpen?'بستن آپلود':'آپلود فایل'}</button>
                {currentFolder&&isCopyableFolder(currentFolder)&&<button type="button" onClick={()=>beginCopyFolder(currentFolder)} disabled={!folderCopyAvailable||copyingFolder} title={folderCopyAvailable?'کپی شاخه همراه با محتویات':'برای کپی کامل شاخه، migration دیتابیس لازم است'} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40"><Copy size={14} className="ml-1 inline"/>کپی</button>}
                {clipboardFolderId&&<button type="button" onClick={()=>void pasteCopiedFolder()} disabled={!folderCopyAvailable||copyingFolder||!currentFolder||currentFolder.folder_type==='root'} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">{copyingFolder?<Loader2 size={14} className="ml-1 inline animate-spin"/>:<ClipboardPaste size={14} className="ml-1 inline"/>}چسباندن</button>}
                {uploadEnabled&&roleCanModifyStructure(role)&&<form onSubmit={e=>{e.preventDefault();void createFolder();}} className="flex gap-1"><input value={folderName} onChange={e=>setFolderName(e.target.value)} placeholder="نام زیرپوشه" aria-label="نام زیرپوشه جدید" className="w-28 rounded-lg border app-border bg-[var(--surface-2)] px-2 py-2 text-xs"/><button type="submit" disabled={creatingFolder||!folderName.trim()} className="rounded-lg border app-border px-2.5 py-2 text-xs disabled:opacity-50">{creatingFolder?<Loader2 size={14} className="animate-spin"/>:'ایجاد شاخه'}</button></form>}
              </div>
            </div>
          </div>
          {currentFolder&&uploadPanelOpen&&<div className="max-h-none shrink-0 border-b app-border p-3 md:p-4 lg:max-h-none lg:overflow-visible">
            <div className="flex flex-wrap items-center gap-2">
              {FILE_MANAGER_UPLOAD_PICKER_ENABLED ? (
                <>
                  <button type="button" onClick={() => uploadPickerRef.current?.open()} disabled={!canUploadFiles||uploading||syncing} className="flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40"><UploadCloud size={16}/>انتخاب فایل</button>
                  <FilePicker ref={uploadPickerRef} accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg" multiple allowPageSelection initialOutputMode="original" disabled={!canUploadFiles||uploading||syncing} onFilesSelected={(picked) => {
                    if(picked.length){setPendingFiles(old=>[...old,...picked.map(createPendingFileDraft)]);setUploadPanelOpen(true);setMessage(`${picked.length} فایل انتخاب شد؛ برای شروع، دکمه «ارسال به آرشیو تلگرام» را بزنید.`);setError('');}
                  }}/>
                </>
              ) : (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white"><UploadCloud size={16}/>انتخاب فایل<input type="file" multiple className="hidden" disabled={!canUploadFiles||uploading||syncing} onChange={e=>{const picked=Array.from(e.target.files||[]);if(picked.length){setPendingFiles(old=>[...old,...picked.map(createPendingFileDraft)]);setUploadPanelOpen(true);setMessage(`${picked.length} فایل انتخاب شد؛ برای شروع، دکمه «ارسال به آرشیو تلگرام» را بزنید.`);setError('');}e.currentTarget.value='';}}/></label>
              )}
              <button type="button" onClick={()=>FILE_MANAGER_DIRECTORY_PICKER_ENABLED ? directoryPickerRef.current?.open() : directoryInput.current?.click()} disabled={!canUploadFiles||uploading} className="flex items-center gap-2 rounded-xl border app-border px-4 py-2.5 text-sm disabled:opacity-40"><FolderOpen size={16}/>انتخاب مسیر ویندوز</button>
              {FILE_MANAGER_DIRECTORY_PICKER_ENABLED ? (
  <FilePicker ref={directoryPickerRef} kind="directory" multiple allowPageSelection={false} disabled={!uploadEnabled||uploading} onFilesSelected={(picked) => {
    if(picked.length){setPendingFiles(old=>[...old,...picked.map(createPendingFileDraft)]);setUploadPanelOpen(true);setMessage(picked.length + ' فایل از پوشه انتخاب شد؛ برای شروع، دکمه «ارسال به آرشیو تلگرام» را بزنید.');setError('');}
  }}/>
) : (
  <input ref={directoryInput} {...directoryProps} type="file" multiple className="hidden" disabled={!uploadEnabled||uploading} onChange={e=>{const picked=Array.from(e.target.files||[]);if(picked.length){setPendingFiles(old=>[...old,...picked.map(createPendingFileDraft)]);setUploadPanelOpen(true);setMessage(picked.length + ' فایل از پوشه انتخاب شد؛ برای شروع، دکمه «ارسال به آرشیو تلگرام» را بزنید.');setError('');}e.currentTarget.value='';}}/>
)}
              <span className="text-xs app-muted">حداکثر ۲۰ مگابایت برای بازیابی از Bot API فعلی تلگرام.</span>
            </div>
            <label className="mt-3 block"><span className="mb-1 block text-xs font-bold app-muted">برچسب‌ها</span><input value={tagInput} onChange={e=>setTagInput(e.target.value)} disabled={uploading} placeholder="فاکتور، قبض انبار، بیمه…" className="w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/></label>
            {pendingFiles.length>0&&<div className="mt-3 rounded-xl border app-border bg-[var(--surface-2)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{pendingFiles.length} فایل در صف</b><button type="button" onClick={()=>setPendingFiles([])} disabled={uploading} className="text-xs app-muted underline">پاک‌کردن صف</button></div><div className="mt-2 max-h-80 space-y-2 overflow-auto">{pendingFiles.slice(0,40).map(draft=><article key={draft.id} className="rounded-xl border app-border bg-[var(--surface)] p-3 space-y-2">
 <div className="flex items-center justify-between gap-2 text-xs"><span className="min-w-0 truncate font-bold">{(draft.file as File&{webkitRelativePath?:string}).webkitRelativePath||draft.file.name}</span><span className="shrink-0 app-muted">{byteLabel(draft.file.size)}</span></div>
 <label className="block text-xs"><span className="mb-1 block app-muted">نام نمایشی مستقل در فایل‌منیجر</span><input value={draft.displayName} disabled={uploading} onChange={e=>setPendingFiles(old=>old.map(item=>item.id===draft.id?{...item,displayName:e.target.value}:item))} className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/></label>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className="block text-xs"><span className="mb-1 block app-muted">نوع سند</span><select value={draft.documentType} disabled={uploading} onChange={e=>setPendingFiles(old=>old.map(item=>item.id===draft.id?{...item,documentType:e.target.value}:item))} className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm">{FILE_DOCUMENT_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 <label className="block text-xs"><span className="mb-1 block app-muted">برچسب‌های همین فایل</span><input value={draft.tags.join(', ')} disabled={uploading} onChange={e=>setPendingFiles(old=>old.map(item=>item.id===draft.id?{...item,tags:[...new Set(e.target.value.split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,20)}:item))} placeholder="فاکتور، قبض انبار…" className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/></label></div>
 <div className="flex flex-wrap gap-x-3 gap-y-2">{CUSTOMS_FILE_OPERATION_SECTIONS.map(([value,label])=><label key={value} className="inline-flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={draft.operationSections.includes(value)} disabled={uploading} onChange={e=>setPendingFiles(old=>old.map(item=>item.id===draft.id?{...item,operationSections:e.target.checked?[...new Set([...item.operationSections,value])]:item.operationSections.filter(section=>section!==value)}:item))}/>{label}</label>)}</div>
 <div className="text-[10px] app-muted">نام اصلی فایل بدون تغییر حفظ می‌شود: {draft.file.name}</div>
 </article>)}{pendingFiles.length>40&&<div className="text-xs app-muted">و {pendingFiles.length-40} فایل دیگر…</div>}</div><button type="button" onClick={()=>void archiveFiles()} disabled={uploading||(true&&cloudflareArchiveStatus?.configured!==true)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{uploading?<Loader2 size={16} className="animate-spin"/>:<Upload size={16}/>}ارسال به آرشیو تلگرام و ثبت فراداده</button></div>}
            {!uploadEnabled&&<p className="mt-2 text-xs app-muted">برای آپلود، پرونده صاحب کالا یا محموله را انتخاب کنید.</p>}
          </div>}
          <div className="fm-file-toolbar"><b className="min-w-0 truncate">{currentFolder?.display_name || 'فایل‌منیجر'} <span className="font-normal app-muted">· {files.length} سند</span></b><span className="fm-branch-count">{childFolders.length} شاخه</span></div>
          <div className="fm-file-content min-h-0 flex-none overflow-visible p-3 md:p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {childFolders.length>0&&<div className="mb-4"><div className="mb-2"><h3 className="text-xs font-bold app-muted">محتویات زیرشاخه</h3></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{childFolders.map(folder=>{const count=folderDescendantCounts[folder.id]||0;return <div key={folder.id} className="flex min-w-0 items-stretch gap-1 rounded-xl border app-border p-1.5 hover:bg-[var(--surface-2)]"><button type="button" onClick={()=>chooseFolder(folder)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 text-right"><span className={'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border '+folderToneClass(folder.folder_type)}>{count>0?<FolderOpen size={24}/>:<Folder size={24}/>}</span><span className="min-w-0 flex-1"><span className="block whitespace-normal break-words text-sm font-bold leading-5">{folder.display_name}</span><span className="mt-1 block text-[10px] app-muted">{folder.folder_type==='accounting_finance'?'حسابداری مالی':folder.is_system?'سیستمی':'سفارشی'}</span><span className={'mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] '+(count>0?'bg-emerald-500/10 text-emerald-600':'bg-[var(--surface-2)] app-muted')}>{count>0?count+' سند فعال':'خالی'}</span></span></button>{isCopyableFolder(folder)&&<button type="button" onClick={()=>beginCopyFolder(folder)} disabled={!folderCopyAvailable} aria-label={'کپی شاخه '+folder.display_name} className="self-center rounded-lg border app-border p-2 disabled:opacity-35"><Copy size={15}/></button>}</div>;})}</div></div>}
            {files.length>0&&<div className="overflow-hidden rounded-xl border app-border"><div className="hidden grid-cols-[minmax(0,1fr)_94px_118px_210px] items-center gap-2 bg-[var(--surface-2)] px-3 py-2 text-[10px] font-bold app-muted sm:grid"><span>نام و اطلاعات سند</span><span>حجم</span><span>تاریخ</span><span className="text-left">عملیات</span></div>{files.map(file=>{const isKnowledge=typeof file.metadata?.knowledgeSourceId==='string';const knowledgeStatus=String(file.metadata?.knowledgeStatus||'');const knowledgeStatusLabel=({draft:'پیش‌نویس',pending_review:'در انتظار تأیید',active:'فعال',rejected:'رد شده',superseded:'جایگزین‌شده',revoked:'لغوشده'} as Record<string,string>)[knowledgeStatus]||knowledgeStatus;const isTelegram=Boolean(file.file_asset_id || file.metadata?.copyAliasFileAssetId);const displayName=typeof file.metadata?.documentName==='string'?file.metadata.documentName:file.original_name;const tags=Array.isArray(file.tags)?file.tags.slice(0,6):[];return <div key={file.id} className="grid gap-2 border-t app-border px-3 py-3 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_94px_118px_210px] sm:items-center sm:gap-2"><div className="flex min-w-0 items-start gap-3"><FileText size={20} className={isTelegram?'mt-0.5 shrink-0 text-emerald-600':'mt-0.5 shrink-0 text-[var(--primary)]'}/><div className="min-w-0"><div className="break-words text-sm font-bold">{displayName}</div>{displayName!==file.original_name&&<div className="mt-0.5 break-words text-[10px] app-muted">نام اصلی: {file.original_name}</div>}{tags.length>0&&<div className="mt-1 flex flex-wrap gap-1">{tags.map(tag=><span key={tag} className="rounded-full border app-border px-2 py-0.5 text-[10px] app-muted">{tag}</span>)}</div>}{Array.isArray(file.operation_sections)&&file.operation_sections.length>0&&<div className="mt-1 flex flex-wrap gap-1">{file.operation_sections.map(section=><span key={section} className="rounded-full bg-[var(--primary)]/10 px-2 py-0.5 text-[10px] text-[var(--primary)]">{CUSTOMS_FILE_OPERATION_SECTIONS.find(([key])=>key===section)?.[1]||section}</span>)}</div>}<div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] app-muted"><span className={isKnowledge?'text-sky-600':isTelegram?'text-emerald-600':'text-amber-600'}>{isKnowledge?'دانشنامه هوش مصنوعی':isTelegram?'آرشیو تلگرام':'بایگانی قبلی وب‌سایت'}</span><span>·</span><span>{file.mime_type||'نوع نامشخص'}</span>{isKnowledge&&knowledgeStatusLabel&&<><span>·</span><span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-sky-700">{knowledgeStatusLabel}</span><span>·</span><span>{Number(file.metadata?.extractedChars||0).toLocaleString('fa-IR')} نویسه متن</span></>}</div></div></div><span className="text-xs app-muted">{byteLabel(file.size_bytes)}</span><span className="text-xs app-muted">{new Date(file.created_at).toLocaleDateString('fa-IR')}</span><div className="flex flex-wrap items-center gap-1 sm:justify-end"><button type="button" onClick={()=>void previewDocument(file)} disabled={!(file.mime_type||'').startsWith('image/')&&file.mime_type!=='application/pdf'&&file.mime_type!=='text/plain'} className="inline-flex items-center gap-1 rounded-lg border app-border px-2 py-1.5 text-xs disabled:opacity-35" title="نمایش"><Eye size={13}/>نمایش</button><button type="button" onClick={()=>void copyFileNameForTelegram(displayName)} className="inline-flex items-center gap-1 rounded-lg border app-border px-2 py-1.5 text-xs" title="کپی نام برای جست‌وجو در تلگرام"><Copy size={13}/>نام</button><button type="button" onClick={()=>void transferFileFromManager(file,'pdf-studio')} disabled={!((file.mime_type||'').toLowerCase()==='application/pdf'||(file.mime_type||'').toLowerCase()==='image/jpeg'||(file.mime_type||'').toLowerCase()==='image/png'||/\.(pdf|png|jpe?g)$/i.test(file.original_name))} className="inline-flex items-center gap-1 rounded-lg border app-border px-2 py-1.5 text-xs disabled:opacity-35" title="بازکردن در PDF Studio"><FileText size={13}/>PDF</button><button type="button" onClick={()=>void transferFileFromManager(file,'chat')} className="inline-flex items-center gap-1 rounded-lg border app-border px-2 py-1.5 text-xs" title="انتقال به چت"><MessageCircle size={13}/>چت</button><button type="button" onClick={()=>void downloadFile(file)} className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2 py-1.5 text-xs font-bold text-white" title="دانلود"><Download size={13}/>دانلود</button>{true&&!isKnowledge&&['owner','admin'].includes(role)&&<button type="button" onClick={()=>void archiveFileFromManager(file)} className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2 py-1.5 text-xs font-bold text-red-600" title="بایگانی از فهرست؛ بدون حذف فایل اصلی تلگرام"><Trash2 size={13}/>بایگانی</button>}{isKnowledge&&<span className="inline-flex items-center gap-1 rounded-lg border app-border px-2 py-1.5 text-xs app-muted">حذف در حال انتقال</span>}</div></div>;})}</div>}
            {childFolders.length===0&&files.length===0&&<div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed app-border p-6 text-center"><FolderOpen size={30} className="mb-2 text-[var(--primary)]"/><b className="text-sm">این مسیر خالی است</b><p className="mt-1 text-xs app-muted">از «آپلود فایل» برای ثبت سند استفاده کنید.</p></div>}
          </div>
        </section>
      </section>
      <p className="text-xs app-muted">همگام‌سازی کامل سازمان با یک کلیک و پس از انتخاب یک‌باره پوشه ذخیره انجام می‌شود. کنار هر سند فایل متنی اطلاعات عملیاتی و مالی ساخته می‌شود؛ اسناد اصلی بدون اجازه حذف یا بازنویسی نمی‌شوند.</p>
      {preview&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label={'پیش‌نمایش '+preview.name}><section className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border app-border bg-[var(--surface)] shadow-2xl"><header className="flex shrink-0 items-center justify-between gap-3 border-b app-border px-4 py-3"><b className="min-w-0 truncate text-sm">{preview.name}</b><button type="button" onClick={()=>setPreview(null)} className="rounded-lg border app-border p-2" aria-label="بستن پیش‌نمایش"><X size={17}/></button></header><div className="min-h-0 flex-1 overflow-auto p-2">{preview.mime.startsWith('image/')?<img src={preview.url} alt={preview.name} className="mx-auto max-h-[82dvh] max-w-full object-contain"/>:preview.mime==='application/pdf'?<iframe src={preview.url} title={preview.name} className="h-[82dvh] w-full rounded-lg bg-white"/>:<iframe src={preview.url} title={preview.name} sandbox="" className="h-[82dvh] w-full rounded-lg bg-white"/>}</div></section></div>}
    </div>
  </main>;
};

export default FileManagerPage;
