import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const shipment = read('src/pages/ShipmentFirstPage.tsx');
const manager = read('src/pages/FileManagerPage.tsx');
const ai = read('src/components/CustomsStageDocumentAI.tsx');
const migration = read('supabase/migrations/20261118120000_customs_per_file_operation_extractions.sql');
const gateway = read('supabase/functions/messenger-gateway/index.ts');

describe('per-file customs document lifecycle', () => {
  it('defers shipment document upload and per-file metadata until the Cloudflare File Manager module', () => {
    expect(shipment).not.toMatch(/supabase\s*\./);
    expect(shipment).not.toContain('shipment_documents');
    expect(shipment).toContain('در حال انتقال به Cloudflare · مرحله ۵');
    expect(shipment).not.toContain('storage_backend');
    expect(shipment).not.toContain('telegram_archive_requested');
  });
  it('archives File Manager drafts one-by-one and persists each row’s own tags and operation sections', () => {
    expect(manager).toContain('type PendingFileDraft={id:string;file:File;displayName:string;documentType:string;tags:string[];operationSections:string[]}');
    expect(manager).toContain('for(const draft of queue)');
    expect(manager).not.toContain('uploadTelegramArchivedFile');
    expect(manager).toContain('getCloudflareFileManagerArchiveStatus()');
    expect(manager).toContain('uploadCloudflareFileManagerFile(fileToUpload,{');
    expect(manager).toContain('documentType,documentName:displayName,tags,operationSections:draft.operationSections,idempotencyKey,');
    expect(read('src/lib/cloudflareFileManager.ts')).toContain('operation_sections: JSON.stringify(input.operationSections.slice(0, 20))');
  });
  it('stores each file’s section extraction separately and prevents extraction before assignment', () => {
    expect(ai).toContain('if(!isCustomsDocumentAssignedToSection(file.operationSections,section))');
    expect(ai).toContain('operation_section:section');
    expect(ai).toContain('onConflict:\'declaration_id,source_key,operation_section\'');
    expect(ai).toContain('extractAllAssigned');
    expect(migration).toContain('create table if not exists public.customs_document_extractions');
    expect(migration).toContain('unique (declaration_id,source_key,operation_section)');
  });
  it('propagates per-document operation assignment and tags into the archived File Manager record', () => {
    expect(migration).toContain('add column if not exists tags text[] not null default');
    expect(gateway).toContain('tags,operation_sections,file_size_bytes');
    expect(gateway).toContain('const storedTags=Array.isArray(document.tags)');
    expect(gateway).toContain('tags,\n    operation_sections:sections');
  });
});
