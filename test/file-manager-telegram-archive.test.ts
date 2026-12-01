import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare D1 File Manager module', () => {
  const logicalFolders = read('supabase/migrations/20261024130726_file_manager_logical_folders_telegram_archive.sql');
  const uploadJobs = read('supabase/migrations/20261024130735_file_manager_upload_jobs.sql');
  const reconciliation = read('supabase/migrations/20261024170055_file_manager_upload_reconciliation_fields.sql');
  const uploadWorker = read('worker/file-manager-upload-api.ts');
  const backupWorker = read('worker/file-manager-backup-api.ts');
  const apiWorker = read('worker/file-manager-api.ts');
  const apiTests = read('worker/file-manager-api.test.ts');
  const page = read('src/pages/FileManagerPage.tsx');
  const adapter = read('src/lib/cloudflareFileManager.ts');
  const picker = read('src/features/file-manager/FileManagerFilePicker.tsx');
  const helpers = read('src/lib/fileManager.ts');
  const portable = read('src/lib/fileManagerPortableSyncService.ts');

  it('keeps tenant-scoped logical folders and durable Telegram upload receipts', () => {
    expect(logicalFolders).toContain("'owners-root', 'root', 'صاحبان کالا'");
    expect(logicalFolders).toContain("'accounting-finance', 'accounting_finance', 'حسابداری مالی'");
    expect(logicalFolders).toContain('trg_ensure_shipment_file_manager_folders');
    expect(uploadJobs).toContain('file_manager_upload_jobs_idempotency_uq');
    expect(reconciliation).toContain('telegram_file_id text null');
    expect(uploadWorker).toContain('FILE_UPLOAD_RECONCILIATION_REQUIRED');
    expect(uploadWorker).toContain('MAX_ARCHIVE_BYTES = 20 * 1024 * 1024');
  });

  it('uses Cloudflare D1 for File Manager and declaration document selection', () => {
    for (const source of [page, picker, helpers, portable]) expect(source).not.toContain('supabase');
    expect(page).toContain('listCloudflareFileManagerFolders');
    expect(page).toContain('listCloudflareFileManagerFiles');
    expect(page).toContain('searchCloudflareFileManager');
    expect(page).toContain('uploadCloudflareFileManagerFile');
    expect(page).toContain('downloadCloudflareFileManagerFile');
    expect(page).toContain('archiveCloudflareFileManagerFile');
    expect(page).toContain('consumeAppFileTransfer');
    expect(adapter).toContain('/api/file-manager/uploads?');
    expect(adapter).toContain('/api/files/');
  });

  it('supports audited folder and file metadata mutations through D1 endpoints', () => {
    expect(adapter).toContain('renameCloudflareFileManagerFolder');
    expect(adapter).toContain('deleteCloudflareFileManagerFolder');
    expect(adapter).toContain('updateCloudflareFileManagerFile');
    expect(adapter).toContain('moveCloudflareFileManagerFile');
    expect(apiWorker).toContain('deleteEmptyFolder');
    expect(apiWorker).toContain('updateFileMetadata');
    expect(apiWorker).toContain('moveFile');
    expect(apiWorker).toContain('insertAudit');
  });

  it('lists archived documents only through the explicit owner/admin filter', () => {
    expect(adapter).toContain("include_archived: 'true'");
    expect(apiWorker).toContain('FILE_ARCHIVE_LIST_FORBIDDEN');
    expect(apiWorker).toContain('COALESCE(is_archived,0)=?');
    expect(apiTests).toContain('lists archived files only through the explicit owner/admin archive filter');
    expect(apiTests).toContain('denies non-admin users from enumerating archived files');
  });

  it('keeps the document picker on the same D1 File Manager source', () => {
    expect(picker).toContain('listCloudflareFileManagerFolders');
    expect(picker).toContain('listCloudflareFileManagerFiles');
    expect(picker).toContain('folder.shipment_id === shipmentId');
    expect(picker).toContain('folder.client_id === clientId');
    expect(picker).toContain('دریافت اسناد مرتبط از فایل‌منیجر Cloudflare ناموفق بود.');
  });

  it('enables folder sync only after a database backup has been posted to Telegram', () => {
    const backupAt = page.indexOf('createCloudflareFileManagerDatabaseBackup()');
    const uploadAt = page.indexOf('uploadCloudflareFileManagerFile(item.file');
    expect(page).toContain('const runWindowsSync=async');
    expect(backupAt).toBeGreaterThan(-1);
    expect(uploadAt).toBeGreaterThan(backupAt);
    expect(page).toContain('همگام‌سازی فایل با تلگرام');
    expect(backupWorker).toContain('D1_BACKUP_ENCRYPTION_KEY');
    expect(backupWorker).toContain('D1_BACKUP_TOO_LARGE');
    expect(backupWorker).toContain('binaryStorage: \'telegram\'');
    expect(adapter).toContain('/api/file-manager/uploads/db-backup');
  });

  it('imports ZIP files without deleting or overwriting existing Telegram archives', () => {
    expect(page).toContain('unzipSync');
    expect(page).toContain('await runWindowsSync(inputs)');
    expect(page).toContain('هیچ فایل قبلی حذف یا بازنویسی نشد');
    expect(page).toContain('نسخه اصلی تلگرام حذف نمی‌شود');
    expect(page).toContain("if (!['owner', 'admin'].includes(role))");
    expect(page).not.toContain('if (!true ||');
  });

  it('keeps full organization ZIP export and recursive folder copy explicitly unavailable', () => {
    expect(page).toContain('خروجی ZIP مستقل فعلاً فعال نیست');
    expect(page).toContain('کپی کامل شاخه در حال انتقال به Cloudflare است');
    expect(portable).toContain('در حال انتقال به Cloudflare');
    expect(existsSync(resolve(process.cwd(), 'src/lib/fileManager.ts'))).toBe(true);
    expect(existsSync(resolve(process.cwd(), 'src/lib/fileManagerPortableSyncService.ts'))).toBe(true);
  });
});
