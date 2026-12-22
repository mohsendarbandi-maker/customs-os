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
  it('creates a page record for every PDF page and defaults every page to unselected', () => {
    expect(studioSource).toMatch(/for \(let pageNumber = 1; pageNumber <= previewDocument\.numPages; pageNumber \+= 1\)/);
    expect(studioSource).toMatch(/pageIndex: pageNumber - 1/);
    expect(studioSource).toMatch(/thumbnail: canvas\.toDataURL\('image\/jpeg', previewScale <= 0\.10 \? 0\.42 : previewScale <= 0\.14 \? 0\.5 : 0\.62\)/);
    expect(studioSource).toMatch(/file\.size >= 64 \* 1024 \* 1024 \|\| previewDocument\.numPages > 300/);
    expect(studioSource).toMatch(/file\.size >= 20 \* 1024 \* 1024 \|\| previewDocument\.numPages > 100/);
    expect(studioSource).toMatch(/selected: false/);
  });

  it('renders each page with its source filename, original page number, editable name and selection control', () => {
    expect(studioSource).toMatch(/pages\.map\(\(page, index\) =>/);
    expect(studioSource).toMatch(/src=\{page\.thumbnail\}/);
    expect(studioSource).toMatch(/صفحه اصلی \{page\.pageIndex \+ 1\}/);
    expect(studioSource).toMatch(/source\?\.file\.name \|\| 'PDF'/);
    expect(studioSource).toMatch(/value=\{page\.label\}/);
    expect(studioSource).toMatch(/aria-pressed=\{page\.selected\}/);
    expect(studioSource).toMatch(/onClick=\{\(\) => toggleSelection\(page\.id\)\}/);
  });

  it('toggles only the clicked page selection and supports selecting or clearing all pages', () => {
    expect(studioSource).toMatch(/page\.id === id \? \{ \.\.\.page, selected: !page\.selected \} : page/);
    expect(studioSource).toMatch(/const selectAll = \(\) => setPages\(\(previous\) => previous\.map\(\(page\) => \(\{ \.\.\.page, selected: true \}\)\)\)/);
    expect(studioSource).toMatch(/const clearSelection = \(\) => setPages\(\(previous\) => previous\.map\(\(page\) => \(\{ \.\.\.page, selected: false \}\)\)\)/);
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
    expect(shipmentSource).toMatch(/setSelectedBillOfLadingId\(previous=>previous\|\|id\)/);
    expect(shipmentSource).toMatch(/returnTo:'shipment',primaryDocumentId:document\.id,selectedBillOfLadingId/);
    expect(shipmentSource).toMatch(/navigate\('\/pdf-studio\?fileTransfer='/);
    expect(studioSource).toMatch(/navigate\('\/operations\?shipmentFileTransfer='/);
    expect(appSource).toMatch(/<Route path="\/pdf-studio"[\s\S]*?<PdfStudioPage\/>/);
  });
});