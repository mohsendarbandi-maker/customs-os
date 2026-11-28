import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare File Manager module migration', () => {
  const page = read('src/pages/FileManagerPage.tsx');
  const picker = read('src/features/file-manager/FileManagerFilePicker.tsx');
  const helpers = read('src/lib/fileManager.ts');
  const portable = read('src/lib/fileManagerPortableSyncService.ts');
  const api = read('src/lib/cloudflareFileManager.ts');

  it('uses D1 Worker endpoints for the supported File Manager actions', () => {
    for (const action of ['listCloudflareFileManagerFolders','listCloudflareFileManagerFiles','searchCloudflareFileManager','createCloudflareFileManagerFolder','uploadCloudflareFileManagerFile','downloadCloudflareFileManagerFile','archiveCloudflareFileManagerFile']) expect(page).toContain(action);
    expect(page).not.toContain('supabase');
    expect(picker).not.toContain('supabase');
    expect(picker).toContain('listCloudflareFileManagerFolders');
    expect(picker).toContain('listCloudflareFileManagerFiles');
    expect(helpers).not.toContain('supabase');
    expect(portable).not.toContain('supabase');
    expect(page).toContain('consumeAppFileTransfer');
    expect(page).toContain('createAppFileTransfer');
  });

  it('marks unavailable D1 operations as transferring instead of calling legacy APIs', () => {
    expect(page).toContain('کپی کامل شاخه در حال انتقال به Cloudflare است');
    expect(page).toContain('همگام‌سازی کامل پوشه ویندوز در حال انتقال به Cloudflare است');
    expect(page).toContain('خروجی ZIP کامل سازمان در حال انتقال به Cloudflare است');
    expect(page).toContain('محتوای دانشنامه و فایل‌های استخراج‌شده در حال انتقال به Cloudflare است');
    expect(portable).toContain('در حال انتقال به Cloudflare');
  });

  it('uses safe Persian messages for unknown Worker errors', () => {
    expect(api).toContain('عملیات فایل‌منیجر انجام نشد. لطفاً بعداً دوباره تلاش کنید.');
    expect(api).not.toContain('messages[code] || code');
  });
});
