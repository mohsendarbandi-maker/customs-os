import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { suggestDocumentLabel } from '../lib/pdfStudioUtils';

// These are source-contract characterization tests: the page-selection UI is
// currently implemented inside PdfStudioPage rather than an independently
// exported component/model. Keep these tests read-only against that contract
// until a separately reviewed refactor extracts it.
const studioSource = readFileSync(new URL('./PdfStudioPage.tsx', import.meta.url), 'utf8');
const shipmentSource = readFileSync(new URL('./ShipmentFirstPage.tsx', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('PDF Studio page-selection characterization', () => {
  it('creates lightweight page records at import and defers PDF page parsing', () => {
    expect(studioSource).toMatch(/for \(let pageNumber = 1; pageNumber <= previewDocument\.numPages; pageNumber \+= 1\)/);
    expect(studioSource).toMatch(/pageIndex: pageNumber - 1/);
    expect(studioSource).toMatch(/const PAGE_PREVIEW_WINDOW_SIZE = 24/);
    expect(studioSource).toMatch(/const visiblePages = useMemo\(/);
    expect(studioSource).toMatch(/canvas\.toBlob\(resolve, 'image\/jpeg', 0\.55\)/);
    expect(studioSource).not.toContain('thumbnail: canvas.toDataURL');
    const importWorkflow = studioSource.slice(studioSource.indexOf('const loadFiles'), studioSource.indexOf('const incomingTransferId'));
    expect(importWorkflow).toContain('loadPdfDocumentFromFile(sourceFile)');
    expect(importWorkflow).toContain('metadataLoaded: false');
    expect(importWorkflow).not.toContain('page.getPage(');
    expect(importWorkflow).not.toContain('getTextContent()');
    expect(importWorkflow).not.toContain('page.render(');
    expect(importWorkflow).toMatch(/selected: false/);
  });

  it('renders the active page window with original indices, filenames, labels and selection controls', () => {
    expect(studioSource).toMatch(/visiblePages\.map\(\(page, visibleIndex\) =>/);
    expect(studioSource).toContain("document_id ? `${usage.document_id.slice(0,12)}…` : 'بدون شناسه سند'");
    expect(studioSource).toMatch(/const index = pageWindowStart \+ visibleIndex/);
    expect(studioSource).toMatch(/page\.thumbnail \? <img src=\{page\.thumbnail\}/);
    expect(studioSource).toMatch(/صفحه اصلی \{page\.pageIndex \+ 1\}/);
    expect(studioSource).toMatch(/source\?\.file\.name \|\| 'PDF'/);
    expect(studioSource).toMatch(/value=\{page\.label\}/);
    expect(studioSource).toMatch(/aria-pressed=\{page\.selected\}/);
    expect(studioSource).toMatch(/onClick=\{\(\) => toggleSelection\(page\.id\)\}/);
    expect(studioSource).toMatch(/۲۴ صفحه قبلی/);
    expect(studioSource).toMatch(/۲۴ صفحه بعدی/);
  });

  it('toggles only the clicked page selection and supports selecting or clearing all pages', () => {
    expect(studioSource).toMatch(/page\.id === id \? \{ \.\.\.page, selected: !page\.selected \} : page/);
    expect(studioSource).toMatch(/const selectAll = \(\) => setPages\(\(previous\) => previous\.map\(\(page\) => \(\{ \.\.\.page, selected: true \}\)\)\)/);
    expect(studioSource).toMatch(/const clearSelection = \(\) => setPages\(\(previous\) => previous\.map\(\(page\) => \(\{ \.\.\.page, selected: false \}\)\)\)/);
  });

  it('lets users draw field mapping rectangles directly on the sample page preview', () => {
    expect(studioSource).toContain('پیش‌نمایش صفحه نمونه برای انتخاب محدوده فیلد');
    expect(studioSource).toContain('onPointerDown={event =>');
    expect(studioSource).toContain('onPointerMove={event =>');
    expect(studioSource).toContain('مختصات به‌صورت خودکار ذخیره می‌شود');
    expect(studioSource).not.toContain('X از چپ (%)');
    expect(studioSource).not.toContain('Y از بالا (%)');
    expect(studioSource).not.toContain('عرض (%)');
    expect(studioSource).not.toContain('ارتفاع (%)');
    expect(studioSource).toContain('x, y, width, height,');
  });

  it('recognizes bill-of-lading labels from Persian, English and the BL abbreviation', () => {
    expect(suggestDocumentLabel('بارنامه دریایی', 'scan.pdf', 1)).toBe('بارنامه');
    expect(suggestDocumentLabel('BILL OF LADING', 'scan.pdf', 2)).toBe('بارنامه');
    expect(suggestDocumentLabel('', 'BL-2026.pdf', 3)).toBe('بارنامه');
  });

  it('exports selected pages as a new PDF, while the shipment-return action rebuilds all remaining pages', () => {
    expect(studioSource).toMatch(/const items = onlySelected \? pages\.filter\(\(page\) => page\.selected\) : pages/);
    expect(studioSource).toMatch(/onlySelected \? 'PDF-Studio-Selected-Pages\.pdf' : 'PDF-Studio-Merged\.pdf'/);
    expect(studioSource).toMatch(/const bytes = await createPdfBytes\(pages\)/);
    expect(studioSource).toMatch(/new File\(\[toArrayBuffer\(bytes\)\]/);
  });

  it('opens the editor from shipment registration and returns the edited document to the operations route', () => {
    expect(shipmentSource).toMatch(/createAppFileTransfer\(pendingDocuments\.map\(item=>item\.file\),\s*'pdf-studio'/);
    expect(shipmentSource).toMatch(/setSelectedBillOfLadingId\(id\)/);
    expect(shipmentSource).toMatch(/pageNumberMap:item\.pageNumberMap/);
    expect(shipmentSource).toMatch(/returnTo:'shipment',primaryDocumentId:document\.id,selectedBillOfLadingId/);
    expect(shipmentSource).toMatch(/navigate\('\/pdf-studio\?fileTransfer='/);
    expect(studioSource).toMatch(/navigate\('\/operations\?shipmentFileTransfer='/);
    expect(appSource).toMatch(/<Route path="\/pdf-studio"[\s\S]*?<PdfStudioPage\/>/);
  });
});