import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const page = read('src/pages/ClientDocumentManagerPage.tsx');
const worker = read('worker/client-documents-api.ts');
const fileManagerWorker = read('worker/file-manager-api.ts');

describe('ClientDocumentManagerPage PDF page selection', () => {
  it('keeps the integration behind the default-off flag and Cloudflare D1 host gate', () => {
    expect(page).toContain('isCloudflareD1AuthHost()&&PDF_PAGE_SELECTOR_UPLOADS_ENABLED');
    expect(page).toContain('await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey})');
  });

  it('archives the original PDF in full and then persists this section association', () => {
    expect(page).toContain("saveCloudflareFileManagerPageSelection(archived.fileAssetId,'client-documents',staged.pageSelection)");
    expect(fileManagerWorker).toContain("'client-documents'");
    expect(fileManagerWorker).toContain('pageSelections[pageSelectionContext] = pageSelection');
  });

  it('offers the shared selector with per-page selection, editable labels, reorder and rotation', () => {
    expect(page).toContain('<PdfPageSelector');
    expect(page).toContain('onToggleSelection');
    expect(page).toContain('onChangeLabel');
    expect(page).toContain('onReorderPage');
    expect(page).toContain('چرخش ۹۰ درجهٔ انتخاب‌شده‌ها');
  });

  it('reloads the client-specific association from existing File Manager metadata', () => {
    expect(worker).toContain('pageSelections');
    expect(worker).toContain('client-documents');
    expect(page).toContain('parseClientPageSelection(item.client_document_page_selection)');
  });
});
