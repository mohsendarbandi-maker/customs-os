import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const sw = fs.readFileSync(path.join(root, 'src/sw.ts'), 'utf8');

describe('PWA navigation cache', () => {
  it('serves navigations only from the current revisioned Workbox precache shell', () => {
    expect(sw).toContain("createHandlerBoundToURL('/index.html')");
    expect(sw).toContain('precacheAndRoute(self.__WB_MANIFEST)');
    expect(sw).toContain('navigationHandler');
    expect(sw).not.toContain('NetworkFirst');
    expect(sw).not.toContain('networkTimeoutSeconds');
    expect(sw).not.toContain('customs-os-navigation-v8');
  });

  it('does not route OAuth callback navigations through the cached app shell', () => {
    expect(sw).toContain("!['code','error','error_description','access_token','refresh_token','type'].some(key => url.searchParams.has(key))");
  });

  it('activates the new worker immediately and removes every legacy navigation cache', () => {
    expect(sw).toContain('self.skipWaiting()');
    expect(sw).toContain('clientsClaim()');
    expect(sw).toContain('cleanupOutdatedCaches()');
    expect(sw).toContain('/^customs-os-navigation-v\\\\d+$/');
    expect(sw).toContain('await Promise.all(oldNavigationCaches.map((name) => caches.delete(name)))');
  });

  it('registers the custom injectManifest worker and checks for updates on app load', () => {
    const main = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
    const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    const appShell = fs.readFileSync(path.join(root, 'src/components/AppShell.tsx'), 'utf8');
    expect(vite).toContain("strategies:'injectManifest'");
    expect(vite).toContain('injectRegister:false');
    expect(main).toContain("import { registerSW } from 'virtual:pwa-register'");
    expect(main).toContain("navigator.serviceWorker.register('/sw.js'");
    expect(main).toContain("updateViaCache: 'none'");
    expect(main).toContain('registration.update()');
    expect(main).toContain('immediate: true');
    expect(main).toContain('onRegisteredSW(scriptUrl, registration)');
    expect(main).toContain("customs-os:pwa-update-ready");
    expect(main).toContain("customs-os:pwa-update-request");
    expect(appShell).toContain("customs-os:pwa-update-request");
    expect(main).not.toContain("registerType: 'autoUpdate'");
  });
});
