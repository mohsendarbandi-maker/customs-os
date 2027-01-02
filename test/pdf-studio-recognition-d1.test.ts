import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const pageSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/PdfStudioPage.tsx'), 'utf8');
const apiSource = fs.readFileSync(path.resolve(__dirname, '../worker/pdf-recognition-api.ts'), 'utf8');
const copyAssets = fs.readFileSync(path.resolve(__dirname, '../scripts/copy-tesseract-assets.mjs'), 'utf8');

describe('PDF Studio recognition sample D1 integration', () => {
  it('uses the authenticated D1 API instead of Supabase for recognition samples', () => {
    expect(pageSource).toContain("fetch('/api/pdf-recognition/samples'");
    expect(pageSource).toContain("'/api/pdf-recognition/samples/' + encodeURIComponent(sample.id)");
    expect(pageSource).not.toContain(".from('pdf_document_recognition_samples')");
    expect(pageSource).toContain("anonymizeDocumentPageFeatures");
  });

  it('only submits anonymized local features, field maps and masking terms — never PDF bytes or names', () => {
    expect(pageSource).toContain('features: { version: 1, featureSource:');
    expect(pageSource).toContain('pages: anonymizedPages');
    expect(pageSource).toContain('fieldMappings: sampleFieldMappings.map');
    expect(pageSource).toContain('maskingApplied: true, maskingReviewed: sampleMaskingReviewed, maskTerms');
    expect(pageSource).toContain('پیش‌نمایش نمونه را بررسی کرده‌ام');
    expect(apiSource).toContain('body.maskingReviewed !== true');
    expect(pageSource).not.toContain('sampleFile.arrayBuffer(), sampleHash');
    expect(apiSource).toContain("const sourceFilename = 'sample-anonymized.'");
    expect(apiSource).toContain("const sampleName = 'نمونه ناشناس · '");
  });

  it('offers the 13 required document types and a per-type field/page/area mapping editor', () => {
    for (const type of [
      'bill_of_lading', 'proforma_invoice', 'commercial_invoice', 'packing_list',
      'customs_clearance', 'warehouse_receipt', 'registration_order_permit',
      'certificate_of_origin', 'inspection_certificate', 'insurance_policy',
      'sata', 'technical_catalog', 'power_of_attorney',
    ]) expect(pageSource).toContain("value:'" + type + "'");
    expect(pageSource).toContain('sampleMapPage');
    expect(pageSource).toContain('پیش‌نمایش صفحه نمونه برای انتخاب محدوده فیلد');
    expect(pageSource).toContain('onPointerDown={event =>');
    expect(pageSource).toContain('onPointerMove={event =>');
    expect(pageSource).toContain('افزودن محدوده انتخاب‌شده');
    expect(pageSource).not.toContain('X از چپ (%)');
    expect(pageSource).not.toContain('Y از بالا (%)');
    expect(pageSource).not.toContain('عرض (%)');
    expect(pageSource).not.toContain('ارتفاع (%)');
    expect(pageSource).toContain('x, y, width, height,');
    expect(pageSource).not.toContain('x: x / 100');
    expect(pageSource).not.toContain('y: y / 100');
    expect(pageSource).not.toContain('width: width / 100');
    expect(pageSource).not.toContain('height: height / 100');
    expect(pageSource).toContain('onPointerCancel={() => { sampleSelectionStart.current = null; }}');
  });

  it('allows organization users to add a custom field for the selected document type', () => {
    expect(pageSource).toContain("fetch('/api/pdf-recognition/fields'");
    expect(pageSource).toContain('displayLabel');
    expect(pageSource).toContain('setRecognitionCustomFields');
    expect(pageSource).toContain('setSampleMapField(field.field_key)');
    expect(apiSource).toContain('pdf_document_recognition_custom_fields');
    expect(apiSource).toContain('const allowedFieldKeys = new Set([...FIELD_KEYS, ...customFields.map');
  });

  it('shows per-type sample/mapping coverage and actual provider usage by document', () => {
    expect(pageSource).toContain('پوشش آموزش به تفکیک نوع سند');
    expect(pageSource).toContain('recognitionProviderUsage.map');
    expect(apiSource).toContain('FROM declaration_field_evidence WHERE organization_id=?');
  });

  it('loads Tesseract worker, WASM and Persian language data from the same-origin OCR assets', () => {
    expect(pageSource).toContain("import { createPdfOcrWorker, type PdfOcrWorker } from '../lib/pdfOcrWorker'");
    expect(pageSource).toContain('createPdfOcrWorker(');
    expect(pageSource).not.toContain("createWorker('fas+eng')");
    expect(pageSource).toContain('requestTimeout = window.setTimeout(() => requestController.abort(), 45_000)');
  });

  it('range-loads recognition lab PDFs and bounds preview and save waits', () => {
    expect(pageSource).toContain("loadPdfDocumentFromFile(sampleFile, { preview: true })");
    expect(pageSource).toContain('آماده‌سازی پیش‌نمایش بیش از ۴۵ ثانیه طول کشید');
    expect(pageSource).toContain('Promise.race([renderTask.promise, previewTimeout])');
    expect(pageSource).toContain('renderTask.cancel()');
    expect(pageSource).toContain('samplePageCount > 100');
    expect(pageSource).toContain('requestTimeout = window.setTimeout(() => requestController.abort(), 45_000)');
    expect(pageSource).toContain('requestTimeout = window.setTimeout(() => requestController.abort(), 30_000)');
  });

  it('loads the matching PDF.js module worker from a stable same-origin path', () => {
    expect(pageSource).toContain("GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.compat.js';");
    expect(pageSource).not.toContain('pdfJsWorkerAssetUrl');
    expect(copyAssets).toContain("require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')");
    expect(copyAssets).toContain("path.join(projectRoot,'public','pdfjs')");
  });

  it('soft-deletes the sample through D1 and preserves the stored record', () => {
    expect(pageSource).toContain("method: 'DELETE', credentials: 'same-origin'");
    expect(apiSource).toContain('SET deleted_at=?, updated_at=?');
    expect(apiSource).not.toContain('DELETE FROM pdf_document_recognition_samples');
  });
  it('keeps all three PDF Studio OCR flows on the local worker and reports initialization progress', () => {
    expect(pageSource.split('createPdfOcrWorker(').length - 1).toBe(3);
    expect(pageSource).toContain('PDF_OCR_PROGRESS_LABELS');
    expect(pageSource).not.toContain("createWorker('fas+eng')");
  });

});