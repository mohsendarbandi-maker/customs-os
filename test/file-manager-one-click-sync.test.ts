import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('one-click file manager synchronization migration boundary', () => {
  const page = read('src/pages/FileManagerPage.tsx');
  const sync = read('src/lib/fileManagerSync.ts');
  const portable = read('src/lib/fileManagerPortableSyncService.ts');

  it('shows that direct Windows folder synchronization is disabled until a D1 export API exists', () => {
    expect(page).toContain('همگام‌سازی کامل پوشه ویندوز در حال انتقال به Cloudflare است');
    expect(page).toContain('هیچ تغییری در فایل‌های محلی یا آرشیو ایجاد نشد');
    expect(page).not.toContain('for (const [relativeKey, local] of localFiles)');
    expect(sync).toContain("const ROOT_HANDLE_KEY = 'organization-root-directory'");
  });

  it('keeps portable ZIP import/export explicitly unavailable without a D1 organization snapshot API', () => {
    expect(page).toContain('خروجی ZIP کامل سازمان در حال انتقال به Cloudflare است.');
    expect(page).toContain('ورود ZIP کامل سازمان در حال انتقال به Cloudflare است.');
    expect(portable).toContain('در حال انتقال به Cloudflare');
    expect(portable).not.toContain('supabase');
  });

  it('keeps the SMB/iPhone LAN setup hidden while the Cloudflare migration is active', () => {
    expect(page).toContain('<div className="hidden">');
    expect(page).toContain('<div className="hidden">');
    expect(page.indexOf('<div className="hidden">')).toBeLessThan(page.indexOf('setup-iphone-files-share.ps1'));
  });

  it('preserves local app file handoff and private Cloudflare binary caching', () => {
    expect(page).toContain('createAppFileTransfer');
    expect(page).toContain('consumeAppFileTransfer');
    expect(page).toContain('getCachedPrivateFileBlob');
    expect(page).toContain('downloadCloudflareFileManagerFile');
  });
});
