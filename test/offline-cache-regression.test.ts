import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const queue = read('src/lib/offlineQueue.ts');
const reminders = read('src/features/reminders/RemindersPage.tsx');
const auth = read('src/context/AuthContext.tsx');
describe('offline cache and retired RPC queue migration boundary', () => {
  it('retains the established IndexedDB database and both existing stores', () => {
    expect(queue).toContain("const DB_NAME = 'customs-os-offline'");
    expect(queue).toContain("const STORE_NAME = 'rpc_queue'");
    expect(queue).toContain("const QUERY_CACHE_STORE_NAME = 'query_cache'");
    expect(queue).toContain('const DB_VERSION = 6');
    expect(queue).toContain('indexedDB.open(DB_NAME, DB_VERSION)');
    expect(queue).toContain('MAX_QUERY_CACHE_AGE_MS');
    expect(queue).toContain('MAX_AUTH_PROFILE_CACHE_AGE_MS');
  });
  it('scopes cache entries to both user and organization and bounds their age and count', () => {
    expect(queue).toContain('const makeQueryCacheKey = (namespace: string, userId: string, organizationId: string) =>');
    expect(queue).toContain('userId, organizationId, namespace');
    expect(queue).toContain('record.userId !== userId');
    expect(queue).toContain('record.organizationId !== organizationId');
    expect(queue).toContain('MAX_QUERY_CACHE_ENTRIES_PER_SCOPE');
  });
  it('never replays queued RPC writes while the corresponding Cloudflare API is pending', () => {
    expect(queue).toContain('CLOUDFLARE_TRANSFER_IN_PROGRESS');
    expect(queue).toContain('rpcWithOfflineQueue');
    expect(queue).toContain('flushOfflineQueue = async (): Promise<QueuedRpc[]> => listQueue()');
    expect(queue).toContain('export const enqueueRpc = async (functionName: string): Promise<null> =>');
    expect(queue).toContain('throw new Error');
    expect(queue).toContain('CLOUDFLARE_TRANSFER_IN_PROGRESS');
    expect(queue).toContain('export const retryQueuedRpc = async (_id: string): Promise<void> =>');
    expect(queue).not.toContain("window.addEventListener('online'");
    expect(queue).not.toContain('currentUserId');
  });
  it('keeps the server-owned HttpOnly session authoritative and preserves identity on temporary network errors', () => {
    expect(auth).toContain("fetch('/api/auth/session'");
    expect(auth).toContain("credentials: 'same-origin'");
    expect(auth).toContain("cache: 'no-store'");
    expect(auth).toContain('A temporary network error must not silently erase the last known identity.');
    expect(auth).not.toContain('readOfflineQueryCache');
    expect(reminders).toContain('cloudflareRemindersApi');
    expect(reminders).toContain('readDraftValue(composerDraftKey)');
    expect(reminders).toContain('customs-os-reminder-composer-v2:');
    expect(reminders).not.toContain('readOfflineQueryCache');
    expect(reminders).not.toContain('rpcWithOfflineQueue');
  });
});
