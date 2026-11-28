export type QueuedRpcState = 'queued' | 'sending' | 'failed';
export type QueuedRpc = {
  id: string;
  createdAt: string;
  userId: string;
  functionName: string;
  args: Record<string, unknown>;
  attempts: number;
  lastError?: string;
  lastErrorCode?: string;
  nextAttemptAt?: number;
  state?: QueuedRpcState;
};
type QueueListener = (items: QueuedRpc[]) => void;

const DB_NAME = 'customs-os-offline';
const STORE_NAME = 'rpc_queue';
const QUERY_CACHE_STORE_NAME = 'query_cache';
const DB_VERSION = 6;
const MAX_QUERY_CACHE_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_AUTH_PROFILE_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_QUERY_CACHE_ENTRIES_PER_SCOPE = 60;
const MAX_QUERY_CACHE_PAYLOAD_CHARS = 3_500_000;

export const CHAT_RPC = 'chat_insert_message';
export const CHAT_MAX_AUTO_RETRIES = 8;
export const OFFLINE_QUEUEABLE_RPCS = new Set([
  'attach_registration_order',
  'update_case_operational_data',
  'update_shipment_maritime_data',
  'create_operational_reminder',
  CHAT_RPC,
]);

type OfflineQueryCacheRecord<T> = {
  cacheKey: string;
  namespace: string;
  userId: string;
  organizationId: string;
  updatedAt: number;
  payload: T;
};
export type OfflineQueryCacheValue<T> = { payload: T; updatedAt: number };

let dbPromise: Promise<IDBDatabase> | null = null;
const makeQueryCacheKey = (namespace: string, userId: string, organizationId: string) =>
  JSON.stringify([userId, organizationId, namespace]);

const openDb = (): Promise<IDBDatabase> => {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB unavailable'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const queueStore = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        queueStore.createIndex('createdAt', 'createdAt', { unique: false });
        queueStore.createIndex('userId', 'userId', { unique: false });
        queueStore.createIndex('state', 'state', { unique: false });
        queueStore.createIndex('nextAttemptAt', 'nextAttemptAt', { unique: false });
      } else {
        const queueStore = request.transaction?.objectStore(STORE_NAME);
        if (queueStore && !queueStore.indexNames.contains('userId')) queueStore.createIndex('userId', 'userId', { unique: false });
        if (queueStore && !queueStore.indexNames.contains('state')) queueStore.createIndex('state', 'state', { unique: false });
        if (queueStore && !queueStore.indexNames.contains('nextAttemptAt')) queueStore.createIndex('nextAttemptAt', 'nextAttemptAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(QUERY_CACHE_STORE_NAME)) {
        db.createObjectStore(QUERY_CACHE_STORE_NAME, { keyPath: 'cacheKey' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('IndexedDB unavailable'));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('IndexedDB upgrade is blocked by another tab'));
    };
  });
  return dbPromise;
};

/**
 * Store only read snapshots under a key containing the current user and organization.
 * Authentication state is supplied by AuthContext; no access token or credential is stored.
 */
export const saveOfflineQueryCache = async <T,>(
  namespace: string,
  userId: string | null | undefined,
  organizationId: string | null | undefined,
  payload: T,
): Promise<boolean> => {
  if (!namespace || !userId || !organizationId) return false;
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return false;
  }
  if (serialized.length > MAX_QUERY_CACHE_PAYLOAD_CHARS) return false;

  const db = await openDb();
  const record: OfflineQueryCacheRecord<T> = {
    cacheKey: makeQueryCacheKey(namespace, userId, organizationId),
    namespace,
    userId,
    organizationId,
    updatedAt: Date.now(),
    payload,
  };

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(QUERY_CACHE_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(QUERY_CACHE_STORE_NAME);
    store.put(record);
    const listRequest = store.getAll();
    listRequest.onsuccess = () => {
      const now = Date.now();
      const entries = listRequest.result as OfflineQueryCacheRecord<unknown>[];
      entries
        .filter((entry) => !Number.isFinite(entry.updatedAt) || now - entry.updatedAt > MAX_QUERY_CACHE_AGE_MS)
        .forEach((entry) => store.delete(entry.cacheKey));
      const sameScope = entries
        .filter((entry) => entry.userId === userId && entry.organizationId === organizationId && now - entry.updatedAt <= MAX_QUERY_CACHE_AGE_MS)
        .sort((a, b) => b.updatedAt - a.updatedAt);
      sameScope.slice(MAX_QUERY_CACHE_ENTRIES_PER_SCOPE).forEach((entry) => store.delete(entry.cacheKey));
    };
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error || new Error('Unable to save offline query cache'));
    transaction.onabort = () => reject(transaction.error || new Error('Offline query cache write aborted'));
  });
};

export const readOfflineQueryCache = async <T,>(
  namespace: string,
  userId: string | null | undefined,
  organizationId: string | null | undefined,
): Promise<OfflineQueryCacheValue<T> | null> => {
  if (!namespace || !userId || !organizationId) return null;
  const db = await openDb();
  const record = await new Promise<OfflineQueryCacheRecord<T> | null>((resolve, reject) => {
    const request = db.transaction(QUERY_CACHE_STORE_NAME, 'readonly')
      .objectStore(QUERY_CACHE_STORE_NAME)
      .get(makeQueryCacheKey(namespace, userId, organizationId));
    request.onsuccess = () => resolve((request.result as OfflineQueryCacheRecord<T> | undefined) || null);
    request.onerror = () => reject(request.error || new Error('Unable to read offline query cache'));
  });
  if (!record || record.userId !== userId || record.organizationId !== organizationId || !Number.isFinite(record.updatedAt)) return null;
  const maxAge = namespace === 'auth-profile' ? MAX_AUTH_PROFILE_CACHE_AGE_MS : MAX_QUERY_CACHE_AGE_MS;
  if (Date.now() - record.updatedAt > maxAge) {
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(QUERY_CACHE_STORE_NAME, 'readwrite');
      transaction.objectStore(QUERY_CACHE_STORE_NAME).delete(record.cacheKey);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
    return null;
  }
  return { payload: record.payload, updatedAt: record.updatedAt };
};

// The IndexedDB outbox remains readable for recovery. Remote replay is disabled until
// the equivalent authenticated Cloudflare D1 API is deployed.
const queueListeners = new Set<QueueListener>();
const publishQueue = async () => {
  const items = await listQueue();
  queueListeners.forEach(listener => listener(items));
};
export const attachAuthClient = (_client: unknown): void => undefined;
export const startOfflineQueue = (): (() => void) => () => undefined;
export const stopOfflineQueue = (): void => undefined;
export const subscribeOfflineQueue = (listener: QueueListener): (() => void) => {
  queueListeners.add(listener);
  void listQueue().then(listener).catch(() => listener([]));
  return () => queueListeners.delete(listener);
};
export const listQueue = async (): Promise<QueuedRpc[]> => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve((request.result as QueuedRpc[]) || []);
    request.onerror = () => reject(request.error || new Error('Unable to read the offline outbox'));
  });
};
export const flushOfflineQueue = async (): Promise<QueuedRpc[]> => listQueue();
export const enqueueRpc = async (functionName: string): Promise<null> => {
  throw new Error(`عملیات «${functionName}» تا انتقال API به Cloudflare در صف قرار نمی‌گیرد.`);
};
export const removeQueuedRpc = async (id: string): Promise<void> => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Unable to remove the local outbox item'));
    transaction.onabort = () => reject(transaction.error || new Error('Local outbox deletion aborted'));
  });
  await publishQueue();
};
export const retryQueuedRpc = async (_id: string): Promise<void> => {
  throw new Error('صف ارسال عملیات تا انتقال سرویس به Cloudflare غیرفعال است.');
};
export const retryChatMessage = async (_id: string): Promise<void> => {
  throw new Error('ارسال آفلاین پیام تا انتقال سرویس به Cloudflare غیرفعال است.');
};
export const rpcWithOfflineQueue = async (
  functionName: string,
  _args: Record<string, unknown> = {},
): Promise<{ data: null; error: { message: string; code: string } }> => ({
  data: null,
  error: {
    code: 'CLOUDFLARE_TRANSFER_IN_PROGRESS',
    message: `عملیات «${functionName}» هنوز به Cloudflare منتقل نشده است.`,
  },
});

export const isChatQueueItem = (item: QueuedRpc): boolean =>
  item.functionName === CHAT_RPC &&
  typeof item.args.client_uuid === 'string' &&
  typeof item.args.p_conversation_id === 'string';

export const chatClientUuid = (item: QueuedRpc): string | null =>
  isChatQueueItem(item) ? String(item.args.client_uuid) : null;

export const retryDelayMs = (attempts: number): number => {
  const safe = Math.max(0, Math.min(attempts, CHAT_MAX_AUTO_RETRIES));
  return Math.min(30000, 1000 * (2 ** safe));
};

export type ChatErrorCode =
  | 'NETWORK_ERROR'
  | 'AUTH_ERROR'
  | 'PERMISSION_ERROR'
  | 'VALIDATION_ERROR'
  | 'SERVER_ERROR'
  | 'RATE_LIMIT'
  | 'UNKNOWN';

export const classifyChatError = (error: unknown): ChatErrorCode => {
  const value = error as { code?: unknown; status?: unknown; message?: unknown };
  const code = typeof value?.code === 'string' ? value.code.toUpperCase() : '';
  const status = typeof value?.status === 'number' ? value.status : undefined;
  const message = typeof value?.message === 'string' ? value.message.toLowerCase() : '';
  if (code === 'PGRST301' || status === 401 || /jwt|session|not authenticated|احراز هویت|نشست/.test(message)) return 'AUTH_ERROR';
  if (code === '42501' || status === 403 || /permission|forbidden|not allowed|دسترسی|مجاز نیست/.test(message)) return 'PERMISSION_ERROR';
  if (status === 429 || /rate limit|too many requests|محدودیت درخواست/.test(message)) return 'RATE_LIMIT';
  if (code === '22P02' || code === '23514' || status === 400 || /invalid|validation|نامعتبر|الزامی|طولانی‌تر/.test(message)) return 'VALIDATION_ERROR';
  if (status !== undefined && status >= 500) return 'SERVER_ERROR';
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || /network|fetch|failed to fetch|offline|timeout|timed out|connection|اتصال/.test(message)) return 'NETWORK_ERROR';
  return 'UNKNOWN';
};
