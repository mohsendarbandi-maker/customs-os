import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const shipment = read('src/pages/ShipmentFirstPage.tsx');
const fileManagerClient = read('src/lib/cloudflareFileManager.ts');
const fileManagerWorker = read('worker/file-manager-api.ts');

describe('ShipmentFirstPage PDF page selection', () => {
  it('keeps the upload selector disabled unless the dedicated flag is explicitly enabled on D1', () => {
    expect(shipment).toContain('PDF_PAGE_SELECTOR_UPLOADS_ENABLED&&isCloudflareD1AuthHost()');
    expect(shipment).toContain('openShipmentDocumentPageSelector(document)');
  });

  it('saves selected original page numbers and labels in the existing File Manager metadata', () => {
    expect(shipment).toContain('buildPdfPageSelection(pageSelectorPages)');
    expect(shipment).toContain("saveCloudflareFileManagerPageSelection(archivedFile.fileAssetId,'shipment-registration',staged.pageSelection)");
    expect(fileManagerClient).toContain(\"method: 'PATCH'\");
    expect(fileManagerClient).toContain('page_selection: pageSelection');
    expect(fileManagerWorker).toContain('pageSelections[pageSelectionContext] = pageSelection');
  });

  it('archives the original full PDF and uses only a temporary selected-page copy for AI extraction', () => {
    expect(shipment).toContain('uploadCloudflareFileManagerFile(staged.file');
    expect(shipment).toContain('createSelectedPdfBytes(document.file,document.pageSelection)');
    expect(shipment).toContain('!document.pageSelection?.length');
    expect(shipment).toContain('const extractionFile=selectedPdfFile||document.file');
    expect(shipment).toContain('فایل اصلی بدون تغییر در فایل‌منیجر باقی می‌ماند');
  });

  it('preserves page associations across the existing PDF Studio transfer unless the source PDF was edited', () => {
    expect(shipment).toContain('pageSelection:item.pageSelection');
    expect(shipment).toContain('pageSelection:!isEdited&&Array.isArray(item.pageSelection)');
  });
});
