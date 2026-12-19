import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDocumentPageFeaturesFromText, recognizeDocumentPage } from '../lib/pdfRecognition';
import { suggestDocumentLabel } from '../lib/pdfStudioUtils';

const studioSource = readFileSync(new URL('./PdfStudioPage.tsx', import.meta.url), 'utf8');

const recognitionSample = (text: string) => {
  const features = buildDocumentPageFeaturesFromText(text);
  return {
    id: 'bill-of-lading-sample',
    document_type: 'بارنامه',
    sample_name: 'نمونه بارنامه',
    source_filename: 'bill-of-lading-sample.pdf',
    page_count: 1,
    features: { pages: [features] },
  };
};

describe('PDF Studio bill-of-lading naming and recognition', () => {
  it('suggests the Persian bill-of-lading label from page text', () => {
    expect(suggestDocumentLabel('بارنامه دریایی شماره ۱۲۳۴۵', 'scan.pdf', 1)).toBe('بارنامه');
  });

  it('suggests the same label from English bill-of-lading text and the BL filename abbreviation', () => {
    expect(suggestDocumentLabel('BILL OF LADING', 'scan.pdf', 2)).toBe('بارنامه');
    expect(suggestDocumentLabel('', 'BL-2026.pdf', 3)).toBe('بارنامه');
  });

  it('recognizes Persian and English bill-of-lading pages against saved document samples', () => {
    const persianText = 'بارنامه دریایی شماره محموله کشتی بندر مقصد';
    const englishText = 'BILL OF LADING cargo shipment vessel port destination';
    const persianFeatures = buildDocumentPageFeaturesFromText(persianText);
    const englishFeatures = buildDocumentPageFeaturesFromText(englishText);

    expect(recognizeDocumentPage(persianFeatures, [recognitionSample(persianText)])?.documentType).toBe('بارنامه');
    expect(recognizeDocumentPage(englishFeatures, [recognitionSample(englishText)])?.documentType).toBe('بارنامه');
  });
});

describe('PDF Studio page-grid behavior contract', () => {
  it('creates a thumbnail and page record with the original page index and unselected state', () => {
    expect(studioSource).toMatch(/for \(let pageNumber = 1; pageNumber <= previewDocument\.numPages; pageNumber \+= 1\)/);
    expect(studioSource).toContain('pageIndex: pageNumber - 1');
    expect(studioSource).toContain("thumbnail: canvas.toDataURL('image/jpeg', 0.72)");
    expect(studioSource).toContain('selected: false');
  });

  it('shows the source filename, original page number, editable suggested name, and selection state', () => {
    expect(studioSource).toContain('src={page.thumbnail}');
    expect(studioSource).toContain('صفحه اصلی {page.pageIndex + 1}');
    expect(studioSource).toContain('source?.file.name || \'PDF\'');
    expect(studioSource).toContain('value={page.label}');
    expect(studioSource).toContain('updatePage(page.id, { label: event.target.value })');
    expect(studioSource).toContain('aria-pressed={page.selected}');
    expect(studioSource).toContain('onClick={() => toggleSelection(page.id)}');
  });

  it('toggles an individual page and keeps select-all and clear-selection behavior', () => {
    expect(studioSource).toContain('page.id === id ? { ...page, selected: !page.selected } : page');
    expect(studioSource).toContain('const selectAll = () => setPages((previous) => previous.map((page) => ({ ...page, selected: true })))');
    expect(studioSource).toContain('const clearSelection = () => setPages((previous) => previous.map((page) => ({ ...page, selected: false })))');
  });

  it('builds a separate PDF from selected pages in their current order', () => {
    expect(studioSource).toContain('const items = onlySelected ? pages.filter((page) => page.selected) : pages');
    expect(studioSource).toContain('const output = await PDFDocument.create()');
    expect(studioSource).toContain('output.copyPages(source, [item.pageIndex])');
    expect(studioSource).toContain('output.addPage(copied)');
    expect(studioSource).toContain('return output.save({ useObjectStreams: true })');
    expect(studioSource).toContain("onlySelected ? 'PDF-Studio-Selected-Pages.pdf' : 'PDF-Studio-Merged.pdf'");
    expect(studioSource).toContain("new Blob([toArrayBuffer(bytes)], { type: 'application/pdf' })");
  });

  it('reorders pages by drag-and-drop and preserves the same order in the page list', () => {
    expect(studioSource).toContain("event.dataTransfer.getData('text/page-index')");
    expect(studioSource).toContain('next.splice(sourceIndex, 1)');
    expect(studioSource).toContain('next.splice(targetIndex, 0, item)');
    expect(studioSource).toContain('draggable={!busy}');
    expect(studioSource).toContain('onDrop={(event) => onDropPage(event, index)}');
  });
});
