import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const page = read('src/pages/FileManagerPage.tsx');
const fileManagerWorker = read('worker/file-manager-api.ts');

describe('File Manager direct PDF page selection', () => {
  it('distinguishes direct uploads from directory-based Windows sync', () => {
    expect(page).toContain('picked.map(file=>createPendingFileDraft(file,true))');
    expect(page).toContain('draft.directUpload && isPdfDraftFile(draft.file)');
    expect(page).toContain('relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath');
    expect(page).toContain('draft.directUpload === true');
  });

  it('requires page selection only for direct PDF uploads behind the default-off D1 flag', () => {
    expect(page).toContain('isCloudflareD1AuthHost() && PDF_PAGE_SELECTOR_UPLOADS_ENABLED');
    expect(page).toContain('openFileManagerPageSelector(missingPageSelection.id)');
    expect(page).toContain('<PdfPageSelector');
  });

  it('uploads the complete original PDF and persists its selected-page association', () => {
    expect(page).toContain('keepOriginalPdf ? { file, optimized: false, savedPercent: 0 }');
    expect(page).toContain('uploadCloudflareFileManagerFile(fileToUpload');
    expect(page).toContain("saveCloudflareFileManagerPageSelection(archivedFile.fileAssetId, 'file-manager', draft.pageSelection)");
    expect(page).toContain('fileManagerPageSelectionForDisplay(file)');
    expect(fileManagerWorker).toContain("'file-manager'");
    expect(fileManagerWorker).toContain('pageSelections[pageSelectionContext] = pageSelection');
  });

  it('keeps the original File Manager folder sync path separate from page selection', () => {
    expect(page).toContain('picked.map(file=>createPendingFileDraft(file))');
    expect(page).toContain('transferredFiles.map(file=>createPendingFileDraft(file))');
    expect(page).toContain("file.name}");
  });
});
