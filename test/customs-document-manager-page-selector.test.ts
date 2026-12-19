import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const page = read('src/pages/CustomsDocumentManagerPage.tsx');
const worker = read('worker/pre-declaration-api.ts');
const fileManagerWorker = read('worker/file-manager-api.ts');

describe('CustomsDocumentManagerPage PDF page selection', () => {
  it('keeps the integration behind the default-off flag and Cloudflare D1 host gate', () => {
    expect(page).toContain('PDF_PAGE_SELECTOR_UPLOADS_ENABLED&&isCloudflareD1AuthHost()');
    expect(page).toContain('await uploadImmediately(files)');
  });

  it('archives each complete original file and then records this page-specific association', () => {
    expect(page).toContain('uploadCloudflareFileManagerFile(file,{...input,idempotencyKey})');
    expect(page).toContain("saveCloudflareFileManagerPageSelection(archived.fileAssetId,'customs-document-manager',staged.pageSelection)");
    expect(fileManagerWorker).toContain("'customs-document-manager'");
    expect(fileManagerWorker).toContain('pageSelections[pageSelectionContext] = pageSelection');
  });

  it('uses only the selected pages for local OCR and restores original PDF page numbers', () => {
    expect(page).toContain('createSelectedPdfBytes(file,d.pageSelection)');
    expect(page).toContain('extractDocumentText(extractionFile,setExtractProgress,d.pageSelection?.length||40)');
    expect(page).toContain('d.pageSelection?.[extractedPage-1]?.pageNumber||extractedPage');
  });

  it('reloads page associations from the existing File Manager metadata JSON', () => {
    expect(worker).toContain('pageSelections');
    expect(worker).toContain('customs-document-manager');
    expect(page).toContain('parseCustomsDocumentPageSelection(d.customs_document_manager_page_selection)');
  });
});
