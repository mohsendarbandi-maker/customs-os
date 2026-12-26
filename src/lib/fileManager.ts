import { safeWindowsFileName } from './safeWindowsFileName';

export type FileArchiveDestination = {
  connectionId: string;
  chatId: string;
  displayName: string;
};

export type TelegramArchiveUpload = {
  fileAssetId: string;
  externalMessageId: string;
  sizeBytes: number | null;
  folderId: string;
  uploadJobId: string;
  alreadyStored: boolean;
};

const FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES = 20 * 1024 * 1024;

/**
 * Builds a deterministic idempotency key from the upload context and bytes.
 * The same file can therefore be safely retried after a page reload or network
 * interruption, while a changed file, folder, or archive destination gets a
 * different key. This hashes bytes only; it does not inspect or parse content.
 */
export async function createTelegramArchiveIdempotencyKey(
  file: File,
  input: {
    folderId: string;
    shipmentId?: string;
    documentType?: string;
    documentName?: string;
    destination: FileArchiveDestination;
  },
): Promise<string> {
  if (file.size <= 0 || file.size > FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES) {
    throw new Error('حجم فایل برای آرشیو قابل بازیابی تلگرام باید بین ۱ بایت تا ۲۰ مگابایت باشد.');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('مرورگر امکان ساخت کلید امن برای جلوگیری از آپلود تکراری را ندارد؛ از مرورگر به‌روز روی HTTPS استفاده کنید.');
  }

  const contentDigest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const contentHash = Array.from(new Uint8Array(contentDigest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const context = [
    'customs-os-telegram-upload-v1',
    input.folderId,
    input.shipmentId || '',
    input.destination.connectionId,
    input.destination.chatId,
    file.name,
    file.type || 'application/octet-stream',
    String(file.size),
    input.documentType || 'other',
    input.documentName || file.name,
    contentHash,
  ].join('\n');
  const keyDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(context));
  const keyHash = Array.from(new Uint8Array(keyDigest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `customs-os-upload-v1:${keyHash}`;
}

async function authorizedRequest(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new Error('درخواست به سرور نرسید. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.');
  }
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.ok === false) {
      const code = String(body?.error || 'REQUEST_FAILED');
      if (code === 'FILE_ARCHIVE_NOT_CONFIGURED') throw new Error('مقصد خصوصی «آرشیو فایل» تلگرام هنوز تنظیم نشده است. از تنظیمات پیام‌رسان‌ها، مقصد آرشیو فایل را ثبت کنید.');
      if (code === 'FILE_UPLOAD_RECONCILIATION_REQUIRED' || code === 'FILE_UPLOAD_JOB_ALREADY_EXISTS_RETRY_WITH_STATUS_CHECK') throw new Error('وضعیت ارسال فایل قطعی نیست؛ برای جلوگیری از نسخه تکراری، ابتدا وضعیت آرشیو را بررسی کنید.');
      if (code === 'FILE_TOO_LARGE_FOR_DESTINATION') throw new Error('حجم فایل از سقف قابل بازیابی در Bot API معمولی تلگرام بیشتر است (۲۰ مگابایت).');
      const uploadErrors: Record<string, string> = {
        FILE_ARCHIVE_FOLDER_INVALID: 'پوشهٔ انتخاب‌شده به این محموله یا صاحب کالا تعلق ندارد.',
        FILE_ARCHIVE_ROLE_FORBIDDEN: 'مجوز لازم برای آرشیو این فایل را ندارید.',
        FILE_ARCHIVE_DESTINATION_REQUIRED: 'مقصد انتخاب‌شده، آرشیو فایل تلگرام نیست.',
        CHAT_NOT_ALLOWED: 'مقصد تلگرام فعال یا مجاز نیست.',
        INVALID_FILE_ARCHIVE_INPUT: 'مشخصات آپلود کامل به سرور نرسید؛ صفحه را تازه‌سازی کنید.',
        FILE_UPLOAD_JOB_CREATE_FAILED: 'سرور نتوانست صف آپلود را ثبت کند.',
        TELEGRAM_UPLOAD_FAILED: 'تلگرام فایل را نپذیرفت؛ اتصال ربات و مقصد آرشیو را بررسی کنید.',
        FILE_UPLOAD_TELEGRAM_RECEIPT_SAVE_FAILED: 'ثبت رسید آرشیو ناموفق بود؛ وضعیت آرشیو باید بازیابی شود.',
        FILE_ARCHIVE_METADATA_SAVE_FAILED: 'ثبت مشخصات فایل در وب‌سایت کامل نشد؛ وضعیت آرشیو باید بازیابی شود.',
      };
      throw new Error(uploadErrors[code] || `خطای درخواست: ${code}`);
    }
    return body;
  }
  if (!response.ok) throw new Error((await response.text().catch(() => '')) || `درخواست ناموفق بود (${response.status}).`);
  return response;
}

export async function getFileArchiveDestination(): Promise<FileArchiveDestination> {
  const body = await authorizedRequest('/api/messenger/file-archive-destination');
  if (!body?.destination?.connectionId || !body?.destination?.chatId) {
    throw new Error('مقصد آرشیو تلگرام در دسترس نیست.');
  }
  return body.destination as FileArchiveDestination;
}

/**
 * Uploads bytes directly to the existing Telegram messenger gateway.
 * No OCR, extraction, antivirus/content scanning or AI processing is invoked
 * by this File Manager upload path. Access controls remain server-enforced.
 */
export async function getDefaultShipmentUploadFolder(shipmentId: string): Promise<{ id: string; shipment_id: string | null; client_id?: string | null; folder_type: string }> {
  if (!shipmentId) throw new Error('شناسه محموله معتبر نیست.');
  const result = await authorizedRequest('/api/file-manager/folders');
  const folders = Array.isArray(result?.folders) ? result.folders : [];
  const folder = folders.find((item: any) => item?.shipment_id === shipmentId && item?.folder_type === 'other');
  if (!folder) throw new Error('پوشه محموله آماده نیست؛ ابتدا محموله را ذخیره کنید یا ساختار پوشه‌ها را بررسی کنید.');
  return folder as { id: string; shipment_id: string | null; client_id?: string | null; folder_type: string };
}

export async function getDefaultClientUploadFolder(clientId: string): Promise<{ id: string; shipment_id: null; client_id: string; folder_type: string }> {
  if (!clientId) throw new Error('شناسه صاحب کالا معتبر نیست.');
  const result = await authorizedRequest('/api/file-manager/folders');
  const folders = Array.isArray(result?.folders) ? result.folders : [];
  const folder = folders.find((item: any) => item?.client_id === clientId && item?.folder_type === 'client' && !item?.shipment_id);
  if (!folder) throw new Error('پوشه صاحب کالا آماده نیست؛ ساختار پوشه‌ها را تازه‌سازی کنید.');
  return folder as { id: string; shipment_id: null; client_id: string; folder_type: string };
}

export async function uploadTelegramArchivedFile(
  file: File,
  input: {
    folderId: string;
    shipmentId?: string;
    documentType?: string;
    documentName?: string;
    tags?: string[];
    destination?: FileArchiveDestination;
    idempotencyKey?: string;
  },
): Promise<TelegramArchiveUpload> {
  if (file.size <= 0) throw new Error('فایل خالی است.');
  if (file.size > FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES) {
    throw new Error('برای اینکه فایل با Bot API معمولی تلگرام قابل بازیابی هم باشد، حجم هر فایل در حال حاضر حداکثر ۲۰ مگابایت است.');
  }

  // Never pass hidden/dot-prefixed or otherwise invalid path components to the
  // browser/Worker upload pipeline. Keep the original bytes and MIME type intact.
  const safeName = safeWindowsFileName(file.name || 'document');
  const uploadFile = file.name === safeName ? file : new File([file], safeName, {
    type: file.type || 'application/octet-stream',
    lastModified: file.lastModified,
  });
  const safeDocumentName = input.documentName
    ? safeWindowsFileName(input.documentName)
    : safeName;
  const destination = input.destination || await getFileArchiveDestination();
  const idempotencyKey = input.idempotencyKey || await createTelegramArchiveIdempotencyKey(uploadFile, {
    folderId: input.folderId,
    ...(input.shipmentId ? { shipmentId: input.shipmentId } : {}),
    documentType: input.documentType,
    documentName: safeDocumentName,
    destination,
  });
  const query = new URLSearchParams({
    chatId: destination.chatId,
    folderId: input.folderId,
    ...(input.shipmentId ? { shipmentId: input.shipmentId } : {}),
    documentType: input.documentType || 'other',
    documentName: safeDocumentName,
    tags: JSON.stringify((input.tags || []).slice(0, 20)),
  });

  const response = await authorizedRequest(
    `/api/messenger/uploads/${encodeURIComponent(destination.connectionId)}?${query.toString()}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': uploadFile.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(uploadFile.name),
        'X-File-Size': String(uploadFile.size),
        'Idempotency-Key': idempotencyKey,
      },
      body: uploadFile,
    },
  );
  if (!response?.fileAssetId) throw new Error('تلگرام فایل را تأیید نکرد؛ وضعیت ذخیره‌سازی قطعی نیست.');
  return response as TelegramArchiveUpload;
}

/**
 * Requests Telegram archival for an already-uploaded shipment document.
 * The browser keeps the existing private file cache usable while this request runs;
 * the caller may fire-and-forget and retry safely because the gateway uses a
 * content-bound, durable upload idempotency ledger.
 */
export async function archiveShipmentDocumentInBackground(
  documentId: string,
  tags: string[] = [],
): Promise<TelegramArchiveUpload> {
  if (!documentId) throw new Error('شناسه سند معتبر نیست.');
  const body = await authorizedRequest(
    `/api/messenger/documents/${encodeURIComponent(documentId)}/archive`,
    {
      method: 'POST',
      body: JSON.stringify({ tags: tags.slice(0, 20) }),
    },
  );
  if (!body?.fileAssetId) {
    throw new Error('تلگرام رسید آرشیو سند را برنگرداند؛ نسخه امن سند در Storage حفظ شده است.');
  }
  return body as TelegramArchiveUpload;
}


const privateFileBlobPromises=new Map<string,Promise<Blob>>();
const PRIVATE_FILE_CACHE_TTL_MS=30*24*60*60*1000;
async function privateCacheRequest(cacheKey:string):Promise<Request>{
 let digest=cacheKey;
 try{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cacheKey));digest=Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');}catch{}
 return new Request(new URL('/__customs-os-private-file-cache__/'+digest,window.location.origin).toString());
}
export async function getCachedPrivateFileBlob(cacheKey:string,loader:()=>Promise<Blob>):Promise<Blob>{
 const pending=privateFileBlobPromises.get(cacheKey);if(pending)return pending;
 const task=(async()=>{
  let cache:Cache|null=null,request:Request|null=null;
  try{
   if(typeof caches!=='undefined'){
    cache=await caches.open('customs-os-private-file-cache-v1');request=await privateCacheRequest(cacheKey);
    const cached=await cache.match(request);
    if(cached){const storedAt=Number(cached.headers.get('x-customs-cache-time')||0);if(storedAt&&Date.now()-storedAt<PRIVATE_FILE_CACHE_TTL_MS)return await cached.blob();await cache.delete(request);}
   }
  }catch{}
  const blob=await loader();
  try{if(cache&&request)await cache.put(request,new Response(blob,{status:200,headers:{'Content-Type':blob.type||'application/octet-stream','x-customs-cache-time':String(Date.now())}}));}catch{}
  return blob;
 })();
 privateFileBlobPromises.set(cacheKey,task);
 try{return await task;}finally{if(privateFileBlobPromises.get(cacheKey)===task)privateFileBlobPromises.delete(cacheKey);}
}

export async function downloadTelegramArchivedFile(fileAssetId: string): Promise<Blob> {
  if (!fileAssetId) throw new Error('شناسه فایل معتبر نیست.');
  const response = await fetch(`/api/files/${encodeURIComponent(fileAssetId)}/download`, {
    method: 'GET', credentials: 'same-origin', cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const code = String(body?.error || 'FILE_DOWNLOAD_FAILED');
    if (code === 'SOURCE_FILE_OVER_DOWNLOAD_LIMIT') throw new Error('بازیابی این فایل از Bot API معمولی تلگرام پشتیبانی نمی‌شود؛ برای فایل‌های بزرگ‌تر، Local Bot API Server لازم است.');
    throw new Error(code);
  }
  return response.blob();
}

export const FILE_ARCHIVE_MAX_BYTES = FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES;
