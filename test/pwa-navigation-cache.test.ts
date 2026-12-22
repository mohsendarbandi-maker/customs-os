import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(__dirname, '..');
const sw = fs.readFileSync(path.join(root, 'src/sw.ts'), 'utf8');
describe('PWA navigation cache', () => {
  it('does not persist OAuth callback URLs and rotates the navigation cache', () => {
    expect(sw).toContain("!['code','error','error_description','access_token','refresh_token','type'].some(key=>url.searchParams.has(key))");
    expect(sw).toContain("cacheName:'customs-os-navigation-v8'");
    expect(sw).not.toContain("cacheName:'customs-os-navigation-v7'");
    expect(sw).toContain('networkTimeoutSeconds:1');
  });
  it('registers the custom injectManifest service worker and keeps update confirmation safe', () => {
    const main = fs.readFileSync(path.join(root, 'src/main.tsx'), 'utf8');
    const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    const appShell = fs.readFileSync(path.join(root, 'src/components/AppShell.tsx'), 'utf8');
    expect(vite).toContain("strategies:'injectManifest'");
    expect(vite).toContain('injectRegister:false');
    expect(main).toContain("import { registerSW } from 'virtual:pwa-register'");
    expect(main).toContain("navigator.serviceWorker.register('/sw.js'");
    expect(main).toContain("updateViaCache: 'none'");
    expect(main).toContain('immediate: true');
    expect(main).toContain('onRegisteredSW(scriptUrl, registration)');
    expect(fs.readFileSync(path.join(root, 'src/features/reminders/PwaLifecycle.tsx'), 'utf8')).not.toContain("import { registerSW }");
    expect(main).toContain("customs-os:pwa-update-ready");
    expect(main).toContain("customs-os:pwa-update-request");
    expect(appShell).toContain("customs-os:pwa-update-request");
    expect(main).not.toContain("registerType: 'autoUpdate'");
  });
});
