import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Telegram legacy archive discovery', () => {
  const gateway = read('supabase/functions/messenger-gateway/index.ts');
  const scheduler = read('supabase/migrations/20261208090000_expand_telegram_legacy_file_manager_queue.sql');

  it('discovers eligible active file-manager rows without a shipment-document queue join', () => {
    const processorStart = gateway.indexOf('async function processLegacyFileArchive');
    const processorEnd = gateway.indexOf('async function archiveShipmentDocument', processorStart);
    const processor = gateway.slice(processorStart, processorEnd);
    expect(processor).toContain('.eq("is_archived",false).is("file_asset_id",null)');
    expect(processor).toContain('.filter("metadata->>legacyStorageBackend","eq","supabase")');
    expect(processor).not.toContain('queuedDocumentIds');
    expect(processor).not.toContain('telegram_archive_requested');
  });

  it('restricts this processor to the verified customs_documents bucket', () => {
    expect(gateway).toContain('legacyBucket==="customs_documents"');
    expect(gateway).toContain('LEGACY_STORAGE_BUCKET_UNSUPPORTED');
    expect(gateway).toContain('db.storage.from(legacyBucket).download(path)');
    expect(scheduler).toContain("coalesce(metadata->>'legacyStorageBucket', 'customs_documents') = 'customs_documents'");
  });

  it('keeps archive retries idempotent and preserves source objects until separately approved cleanup', () => {
    expect(gateway).toContain('customs-os-legacy-archive-v1:');
    expect(gateway).toContain('legacyStoragePathPreserved:path');
    expect(gateway).not.toContain('db.storage.from(legacyBucket).remove');
    expect(scheduler).toContain("'x-messenger-outbox-cron-secret'");
    expect(scheduler).toContain("'/api/messenger/archive/legacy/process'");
  });

  it('does not silently enqueue chat or finance buckets in the customs document worker', () => {
    expect(scheduler).not.toContain("'chat-files'");
    expect(scheduler).not.toContain("'finance-receipts'");
  });
});
