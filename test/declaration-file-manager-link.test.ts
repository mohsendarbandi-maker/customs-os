import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('declaration documents reuse canonical File Manager records', () => {
  const registration = read('src/pages/DeclarationRegistrationPage.tsx');
  const picker = read('src/features/file-manager/FileManagerFilePicker.tsx');
  const baseMigration = read('supabase/migrations/20261025213000_declaration_file_manager_file_link.sql');
  const scopeMigration = read('supabase/migrations/20261025224500_enforce_declaration_file_manager_scope.sql');

  it('links existing File Manager records through the D1 declaration API without a second binary upload', () => {
    const api = read('worker/customs-declarations-api.ts');
    const adapter = read('src/lib/cloudflareCustomsDeclarations.ts');
    expect(picker).toContain('row.external_message_id');
    expect(picker).toContain('row.metadata?.telegramFileId');
    expect(picker).toContain('row.metadata?.telegramMessageId');
    expect(api).toContain('DECLARATION_FILE_BINARY_NOT_CONFIRMED');
    expect(api).toContain('telegramMessageId');

    expect(registration).not.toMatch(/supabase|@supabase/i);
    expect(registration).toContain('FileManagerFilePicker');
    expect(registration).toContain('declarationFileManagerFileId');
    expect(api).toContain('declaration_file_manager_file_id');
    expect(api).toContain('DECLARATION_FILE_SCOPE_MISMATCH');
    expect(api).toContain('DECLARATION_FILE_ARCHIVED');
    expect(api).toContain('resolveFile');
    expect(adapter).toContain('/api/declarations');
  });

  it('limits selection to the selected shipment and that shipment owner folder using D1 APIs', () => {
    expect(picker).toContain('listCloudflareFileManagerFolders');
    expect(picker).toContain('listCloudflareFileManagerFiles');
    expect(picker).toContain('folder.shipment_id === shipmentId');
    expect(picker).toContain('folder.client_id === clientId');
    expect(picker).toContain('!row.is_archived');
    expect(picker).toContain('supported(row)');
    expect(picker).not.toContain('supabase');
  });

  it('preserves canonical D1 file metadata reference and keeps binaries in the existing archive', () => {
    expect(baseMigration).toContain('declaration_file_manager_file_id uuid');
    expect(baseMigration).toContain('references public.file_manager_files(id)');
    expect(registration).toContain('declaration_file_manager_file_id');
    expect(registration).toContain('فایل دوباره آپلود نمی‌شود');
    expect(picker).not.toContain('supabase.storage');
  });

  it('enforces same-organization, same-shipment or same-owner scope and blocks archived files', () => {
    expect(scopeMigration).toContain('v_file.organization_id is distinct from new.organization_id');
    expect(scopeMigration).toContain('v_file.is_archived is true');
    expect(scopeMigration).toContain('v_file.shipment_id = new.shipment_id');
    expect(scopeMigration).toContain('v_file.client_id is distinct from v_shipment_client_id');
    expect(scopeMigration).toContain('DECLARATION_FILE_MANAGER_SCOPE_MISMATCH');
  });
});
