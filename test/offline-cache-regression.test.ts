import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const serviceWorker = read('src/sw.ts');
const startup = read('index.html');
const runtime = read('src/main.tsx');
const lifecycle = read('src/features/reminders/PwaLifecycle.tsx');
const queue = read('src/lib/offlineQueue.ts');
const reminders = read('src/features/reminders/RemindersPage.tsx');
const auth = read('src/context/AuthContext.tsx');

describe('offline and background-update safety', () => {
  it('serves navigations from the revisioned precache with an offline shell fallback', () => {
    expect(serviceWorker).toContain("createHandlerBoundToURL('/index.html')");
    expect(serviceWorker).toContain('precacheAndRoute(self.__WB_MANIFEST)');
    expect(serviceWorker).toContain('navigationHandler');
    expect(serviceWorker).not.toContain("cacheName:'customs-os-navigation-v7'");
    expect(serviceWorker).not.toContain('networkTimeoutSeconds:5');
    expect(serviceWorker).not.toContain("new NetworkOnly()");
    expect(serviceWorker).toContain("matchPrecache('/index.html')");
    expect(serviceWorker).toContain("matchPrecache('/offline.html')");
    expect(serviceWorker).toContain('cleanupOutdatedCaches()');
  });

  it('never purges service workers or offline caches during boot and reports startup failures', () => {
    expect(startup).not.toContain('customs-os-sw-reset-v3');
    expect(startup).not.toContain('caches.delete');
    expect(runtime).not.toContain('caches.delete');
    expect(runtime).not.toContain('registration.unregister()');
    expect(runtime).toContain('registration.update()');
    expect(startup).toContain("window.addEventListener('error'");
    expect(startup).toContain("window.addEventListener('unhandledrejection'");
    expect(startup).toContain('customs-os-startup-error');
    expect(startup).toContain('تازه‌سازی');
    expect(runtime).toContain('تازه‌سازی صفحه');
  });

  it('activates the revisioned app shell and retains the in-app update notice', () => {
    expect(runtime).toContain("customs-os:pwa-update-ready");
    expect(runtime).toContain("customs-os:pwa-update-request");
    expect(runtime).toContain('onNeedRefresh() {');
    expect(runtime).toContain('void updateServiceWorker().catch');
    expect(runtime).toContain("navigator.serviceWorker.register('/sw.js'");
    expect(runtime).toContain("updateViaCache: 'none'");
    expect(runtime).toContain('onRegisterError(error)');
    expect(lifecycle).not.toContain('registerSW(');
    expect(lifecycle).not.toContain('pwa-version-notice');
    expect(lifecycle).not.toContain('setNewVersionAvailable(true)');
    expect(serviceWorker).toContain('self.skipWaiting();');
    expect(serviceWorker).toContain('clientsClaim();');
    expect(serviceWorker).not.toContain("event.data.type === 'SKIP_WAITING'");
  });

  it('stores query snapshots in a bounded, user-and-organization-scoped IndexedDB store', () => {
    expect(queue).toContain("const QUERY_CACHE_STORE_NAME = 'query_cache'");
    expect(queue).toContain('const DB_VERSION = 4');
    expect(queue).toContain('MAX_QUERY_CACHE_AGE_MS');
    expect(queue).toContain('MAX_AUTH_PROFILE_CACHE_AGE_MS');
    expect(queue).toContain('MAX_QUERY_CACHE_ENTRIES_PER_SCOPE');
    expect(queue).toContain('if ((await currentUserId()) !== userId) return false');
    expect(queue).toContain('if ((await currentUserId()) !== userId) return null');
    expect(queue).toContain('value.organizationId !== organizationId');
    expect(queue).toContain('let stopOfflineQueue: (() => void) | null = null');
  });

  it('uses offline snapshots for reminders, overview and calendar, and preserves quick-entry drafts per user/org', () => {
    expect(reminders).toContain('readOfflineQueryCache<QueryResult>');
    expect(reminders).toContain('readOfflineQueryCache<ReminderOverview>');
    expect(reminders).toContain('readOfflineQueryCache<CalendarReminderDate[]>');
    expect(reminders).toContain('composerDraftKey=user?.id&&profile?.organization_id');
    expect(reminders).toContain('writeDraftValue(composerDraftKey,draft)');
    expect(reminders).toContain('customs-os-reminder-composer-v2:');
    expect(auth).toContain("readOfflineQueryCache<UserProfile | null>('auth-profile', userId, userId)");
    expect(auth).toContain('offlineProfile.id === userId');
    expect(auth).toContain('offlineProfile.is_active');
  });
});
