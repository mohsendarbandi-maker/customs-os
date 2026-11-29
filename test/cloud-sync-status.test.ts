import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Cloudflare cloud-sync migration boundary', () => {
  const component = read('src/components/CloudSyncStatus.tsx');
  const shell = read('src/components/AppShell.tsx');
  const offlineStatus = read('src/components/OfflineQueueStatus.tsx');
  const queue = read('src/lib/offlineQueue.ts');

  it('does not claim cross-device cloud sync before its Cloudflare API is deployed', () => {
    expect(shell).toContain("import { CloudSyncStatus } from './CloudSyncStatus';");
    expect(shell).toContain('<CloudSyncStatus online={online} enabled={Boolean(profile)} />');
    expect(component).toContain('همگام‌سازی ابری در حال انتقال');
    expect(component).toContain('همگام‌سازی ابری غیرفعال');
    expect(component).toContain('CloudOff');
    expect(component).not.toContain('از فضای ابری مشترک می‌شوند');
  });

  it('keeps the local IndexedDB queue observable without replaying retired RPC writes', () => {
    expect(offlineStatus).toContain('subscribeOfflineQueue');
    expect(offlineStatus).toContain('listQueue()');
    expect(offlineStatus).toContain('flushOfflineQueue()');
    expect(queue).toContain("const DB_NAME = 'customs-os-offline'");
    expect(queue).toContain('CLOUDFLARE_TRANSFER_IN_PROGRESS');
    expect(queue).toContain('flushOfflineQueue = async (): Promise<QueuedRpc[]> => listQueue()');
  });

  it('does not offer a destructive page reload as a substitute for cloud synchronization', () => {
    expect(component).not.toContain('window.confirm(');
    expect(component).not.toContain('window.location.reload()');
    expect(component).toContain('role="status"');
  });

  it('updates local queue counts on queue and connectivity changes', () => {
    expect(offlineStatus).toContain('subscribeOfflineQueue(items=>setCount(items.length))');
    expect(offlineStatus).toContain("window.addEventListener('online',on)");
    expect(offlineStatus).toContain("window.addEventListener('offline',offLine)");
  });
});
