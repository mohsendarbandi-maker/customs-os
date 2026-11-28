import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare D1 File Manager module', () => {
  const logicalFolders = read('supabase/migrations/20261024130726_file_manager_logical_folders_telegram_archive.sql');
  const uploadJobs = read('supabase/migrations/20261024130735_file_manager_upload_jobs.sql');
  const reconciliation = read('supabase/migrations/20261024170055_file_manager_upload_reconciliation_fields.sql');
  const uploadWorker = read('worker/file-manager-upload-api.ts');
  const apiWorker = read('worker/file-manager-api.ts');
  const apiTests = read('worker/file-manager-api.test.ts');
  const page = read('src/pages/FileManagerPage.tsx');
  const adapter = read('src/lib/cloudflareFileManager.ts');
  const picker = read('src/features/file-manager/FileManagerFilePicker.tsx');
  const legacyDocuments = read('src/pages/CustomsDocumentManagerPage.tsx');
  const app = read('src/App.tsx');

  it('keeps tenant-scoped logical folders and durable Telegram upload receipts', () => {
    expect(logicalFolders).toContain("'owners-root', 'root', 'صاحبان کالا'");
    expect(logicalFolders).toContain("'accounting-finance', 'accounting_finance', 'حسابداری مالی'");
    expect(logicalFolders).toContain('trg_ensure_shipment_file_manager_folders');
    expect(uploadJobs).toContain('file_manager_upload_jobs_idempotency_uq');
    expect(reconciliation).toContain('telegram_file_id text null');
    expect(uploadWorker).toContain('FILE_UPLOAD_RECONCILIATION_REQUIRED');
    expect(uploadWorker).toContain('MAX_ARCHIVE_BYTES = 20 * 1024 * 1024');
  });

  it('uses only Cloudflare D1 APIs for file manager operations', () => {
    expect(page).not.toContain('supabase');
    expect(picker).not.toContain('supabase');
    expect(legacyDocuments).not.toContain('supabase');
    expect(page).toContain('listCloudflareFileManagerFolders');
    expect(page).toContain('listCloudflareFileManagerFiles');
    expect(page).toContain('searchCloudflareFileManager');
    expect(page).toContain('uploadCloudflareFileManagerFile');
    expect(page).toContain('downloadCloudflareFileManagerFile');
    expect(page).toContain('archiveCloudflareFileManagerFile');
    expect(page).toContain('restoreCloudflareFileManagerFile');
    expect(page).toContain('moveCloudflareFileManagerFile');
    expect(adapter).toContain('/api/file-manager/uploads?');
    expect(adapter).toContain('/api/files/');
  });

  it('supports folder and file metadata mutations through audited D1 endpoints', () => {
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
    expect(picker).toContain('shipment_id === shipmentId');
    expect(picker).toContain('client_id === clientId');
    expect(picker).toContain('دریافت اسناد مرتبط از فایل‌منیجر Cloudflare ناموفق بود.');
  });

  it('unifies the legacy documents route with the integrated File Manager', () => {
    expect(legacyDocuments).toContain('Navigate to="/file-manager"');
    expect(app).toContain('path="/file-manager"');
    expect(app).toContain('path="/documents"');
  });

  it('clearly marks Windows sync, full ZIP, folder copy and physical Telegram deletion as migrating', () => {
    expect(page).toContain('همگام‌سازی پوشه ویندوز');
    expect(page).toContain('خروجی ZIP کامل سازمان');
    expect(page).toContain('کپی شاخه');
    expect(page).toContain('حذف فیزیکی فایل‌ها');
    expect(page).toContain('در حال انتقال به Cloudflare هستند.');
    expect(page).toContain('حذف از فهرست فعال به‌صورت بایگانی قابل بازیابی انجام می‌شود.');
  });

  it('retires the unused Supabase-bound portable sync and file manager helper modules', () => {
    expect(existsSync(resolve(process.cwd(), 'src/lib/fileManager.ts'))).toBe(false);
    expect(existsSync(resolve(process.cwd(), 'src/lib/fileManagerPortableSyncService.ts'))).toBe(false);
  });
});
