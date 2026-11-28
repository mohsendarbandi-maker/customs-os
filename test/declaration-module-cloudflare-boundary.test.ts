import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('declaration and customs workflow Cloudflare migration boundary', () => {
  const sources = [
    'src/pages/CustomsDocumentManagerPage.tsx',
    'src/pages/CustomsPendingReportPage.tsx',
    'src/pages/DeclarationChecklistPage.tsx',
    'src/pages/DeclarationOperationsChecklistPage.tsx',
    'src/pages/DeclarationRegistrationPage.tsx',
    'src/pages/ExitPage.tsx',
    'src/pages/OperationsPage.tsx',
    'src/pages/PreDeclarationPage.tsx',
    'src/components/CustomsDeclarationWorkflow.tsx',
    'src/components/CustomsExportWorkflow.tsx',
    'src/components/CustomsOtherRegimeWorkflow.tsx',
    'src/components/CustomsTemporaryImportWorkflow.tsx',
    'src/components/CustomsTransitReimportWorkflow.tsx',
    'src/components/CustomsWorkflowAuditHistory.tsx',
    'src/components/CustomsStageDocumentAI.tsx',
  ];

  it('removes all Supabase calls from declaration, checklist, exit and customs AI screens', () => {
    for (const path of sources) {
      const source = read(path);
      expect(source, path).not.toContain('supabase');
      expect(source, path).toContain('CloudflareTransferNotice');
    }
  });

  it('keeps the generic File Manager available while declaration-specific document linking is migrating', () => {
    const fileManager = read('src/pages/FileManagerPage.tsx');
    const documents = read('src/pages/CustomsDocumentManagerPage.tsx');
    expect(fileManager).toContain('listCloudflareFileManagerFolders');
    expect(fileManager).toContain('uploadCloudflareFileManagerFile');
    expect(documents).toContain('مدیریت اسناد گمرکی');
    expect(documents).not.toContain('supabase');
  });

  it('keeps shared Jalali and checklist validation rules inside src/lib, not under Supabase functions', () => {
    expect(read('src/lib/customsDeclarationWorkflow.ts')).toContain('parseJalaliDate');
    expect(read('src/lib/customsChecklistStatus.ts')).toContain('deriveCustomsChecklistCompletion');
    expect(read('src/lib/customsDeclarationWorkflow.ts')).not.toContain('supabase/functions');
    expect(read('src/lib/customsChecklistStatus.ts')).not.toContain('supabase/functions');
  });
});
