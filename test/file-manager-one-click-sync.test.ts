import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('one-click file manager synchronization', () => {
  const page = read('src/pages/FileManagerPage.tsx');
  const sync = read('src/lib/fileManagerSync.ts');
  const portable = read('src/lib/fileManagerPortableSyncService.ts');

  it('backs up D1 to Telegram before uploading selected Windows folder files', () => {
    const backupAt = page.indexOf('createCloudflareFileManagerDatabaseBackup()');
    const uploadAt = page.indexOf('uploadCloudflareFileManagerFile(item.file');
    expect(page).toContain('const runWindowsSync=async');
    expect(page).toContain('getCloudflareFileManagerArchiveStatus()');
    expect(backupAt).toBeGreaterThan(-1);
    expect(uploadAt).toBeGreaterThan(backupAt);
    expect(page).toContain('همگام‌سازی فایل با تلگرام');
    expect(page).toContain('showDirectoryPicker');
    expect(page).toContain('createCloudflareFileManagerContentSha256(item.file)');
    expect(page).toContain('metadata?.contentSha256');
    expect(page).toContain('downloadCloudflareFileManagerFile(existing.file_asset_id)');
    expect(page).toContain('external_message_id');
    expect(page).not.toContain('existing.size_bytes===item.file.size&&Boolean(existing.file_asset_id)');
    expect(page).not.toContain('همگام‌سازی کامل پوشه ویندوز در حال انتقال به Cloudflare است');
    expect(sync).toContain("const ROOT_HANDLE_KEY = 'organization-root-directory'");
  });

  it('imports portable ZIP entries through the same guarded D1 and Telegram sync path', () => {
    expect(page).toContain('unzipSync');
    expect(page).toContain('const importPortableZip=async');
    expect(page).toContain('await runWindowsSync(inputs)');
    expect(page).toContain('خروجی ZIP مستقل فعلاً فعال نیست');
    expect(portable).toContain('در حال انتقال به Cloudflare');
    expect(portable).not.toContain('supabase');
  });

  it('keeps the SMB/iPhone LAN setup hidden while the Cloudflare migration is active', () => {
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
