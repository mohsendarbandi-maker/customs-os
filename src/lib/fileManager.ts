import { safeWindowsFileName } from './safeWindowsFileName';
import {
  createCloudflareFileManagerUploadIdempotencyKey,
  downloadCloudflareFileManagerFile,
  getCloudflareFileManagerArchiveStatus,
  listCloudflareFileManagerFolders,
  uploadCloudflareFileManagerFile,
} from './cloudflareFileManager';

export type FileArchiveDestination = { connectionId: string; chatId: string; displayName: string };
export type TelegramArchiveUpload = {
  fileAssetId: string; externalMessageId: string; sizeBytes: number | null;
  folderId: string; uploadJobId: string; alreadyStored: boolean;
};

const FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES = 20 * 1024 * 1024;

export async function createTelegramArchiveIdempotencyKey(
  file: File,
  input: {
    folderId: string; shipmentId?: string; documentType?: string; documentName?: string;
    destination?: FileArchiveDestination; tags?: string[]; operationSections?: string[];
  },
): Promise<string> {
  return createCloudflareFileManagerUploadIdempotencyKey(file, {
    folderId: input.folderId,
    ...(input.shipmentId ? { shipmentId: input.shipmentId } : {}),
    documentType: input.documentType || 'other',
    documentName: safeWindowsFileName(input.documentName || file.name),
    tags: input.tags || [],
    operationSections: input.operationSections || [],
  });
}

export async function getFileArchiveDestination(): Promise<FileArchiveDestination> {
  const status = await getCloudflareFileManagerArchiveStatus();
  if (!status.configured) throw new Error('مقصد آرشیو تلگرام در Cloudflare هنوز آماده نیست.');
  throw new Error('شناسه مقصد آرشیو در Worker نگهداری می‌شود و در مرورگر قابل دریافت نیست؛ از آپلود مستقیم فایل‌منیجر استفاده کنید.');
}

export async function getDefaultShipmentUploadFolder(shipmentId: string): Promise<{
  id: string; shipment_id: string | null; client_id?: string | null; folder_type: string;
}> {
  const { folders } = await listCloudflareFileManagerFolders();
  const folder = folders.find(item => item.shipment_id === shipmentId && item.folder_type === 'other');
  if (!folder) throw new Error('پوشه اسناد محموله در Cloudflare پیدا نشد.');
  return folder;
}

export async function getDefaultClientUploadFolder(clientId: string): Promise<{
  id: string; shipment_id: null; client_id: string; folder_type: string;
}> {
  const { folders } = await listCloudflareFileManagerFolders();
  const folder = folders.find(item => item.client_id === clientId && item.shipment_id === null && item.folder_type === 'client');
  if (!folder) throw new Error('پوشه صاحب کالا در Cloudflare پیدا نشد.');
  return { id: folder.id, shipment_id: null, client_id: clientId, folder_type: folder.folder_type };
}

export async function uploadTelegramArchivedFile(
  file: File,
  input: {
    folderId: string; shipmentId?: string; documentType?: string; documentName?: string;
    tags?: string[]; operationSections?: string[]; destination?: FileArchiveDestination;
    idempotencyKey?: string;
  },
): Promise<TelegramArchiveUpload> {
  if (file.size <= 0 || file.size > FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES) {
    throw new Error('حجم فایل برای آرشیو تلگرام باید بین ۱ بایت تا ۲۰ مگابایت باشد.');
  }
  const documentType = input.documentType || 'other';
  const documentName = safeWindowsFileName(input.documentName || file.name);
  const tags = input.tags || [];
  const operationSections = input.operationSections || [];
  const idempotencyKey = input.idempotencyKey || await createTelegramArchiveIdempotencyKey(file, {
    folderId: input.folderId, shipmentId: input.shipmentId, documentType, documentName, tags, operationSections,
  });
  const result = await uploadCloudflareFileManagerFile(file, {
    folderId: input.folderId,
    ...(input.shipmentId ? { shipmentId: input.shipmentId } : {}),
    documentType, documentName, tags, operationSections, idempotencyKey,
  });
  return {
    fileAssetId: result.fileAssetId, externalMessageId: result.externalMessageId,
    sizeBytes: result.sizeBytes, folderId: result.folderId,
    uploadJobId: result.uploadJobId, alreadyStored: result.alreadyStored,
  };
}

export async function archiveShipmentDocumentInBackground(
  _documentId: string, _tags: string[] = [],
): Promise<TelegramArchiveUpload> {
  throw new Error('آرشیو مستقیم سند حمل در حال انتقال به Cloudflare است؛ از آپلود مستقیم فایل‌منیجر استفاده کنید.');
}

const privateFileBlobPromises = new Map<string, Promise<Blob>>();
const PRIVATE_FILE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

async function privateCacheRequest(cacheKey: string): Promise<Request> {
  let digest = cacheKey;
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cacheKey));
    digest = Array.from(new Uint8Array(bytes)).map(x => x.toString(16).padStart(2, '0')).join('');
  } catch { /* The unhashed key remains local to the private cache namespace. */ }
  return new Request(new URL('/__customs-os-private-file-cache__/' + digest, window.location.origin).toString());
}

export async function getCachedPrivateFileBlob(cacheKey: string, loader: () => Promise<Blob>): Promise<Blob> {
  const pending = privateFileBlobPromises.get(cacheKey);
  if (pending) return pending;
  const task = (async () => {
    let cache: Cache | null = null;
    let request: Request | null = null;
    try {
      if (typeof caches !== 'undefined') {
        cache = await caches.open('customs-os-private-file-cache-v1');
        request = await privateCacheRequest(cacheKey);
        const cached = await cache.match(request);
        if (cached) {
          const storedAt = Number(cached.headers.get('x-customs-cache-time') || 0);
          if (storedAt && Date.now() - storedAt < PRIVATE_FILE_CACHE_TTL_MS) return cached.blob();
          await cache.delete(request);
        }
      }
    } catch { /* Continue with the authenticated Cloudflare download. */ }
    const blob = await loader();
    try {
      if (cache && request) {
        await cache.put(request, new Response(blob, {
          status: 200,
          headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-customs-cache-time': String(Date.now()) },
        }));
      }
    } catch { /* Private cache is an optimization, not a storage dependency. */ }
    return blob;
  })();
  privateFileBlobPromises.set(cacheKey, task);
  try { return await task; }
  finally { if (privateFileBlobPromises.get(cacheKey) === task) privateFileBlobPromises.delete(cacheKey); }
}

export async function downloadTelegramArchivedFile(fileAssetId: string): Promise<Blob> {
  if (!fileAssetId) throw new Error('شناسه فایل معتبر نیست.');
  return getCachedPrivateFileBlob('telegram:' + fileAssetId, () => downloadCloudflareFileManagerFile(fileAssetId));
}

export const FILE_ARCHIVE_MAX_BYTES = FILE_ARCHIVE_MAX_DOWNLOADABLE_BYTES;
