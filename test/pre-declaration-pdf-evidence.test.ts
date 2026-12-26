import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPdfPageEvidenceIndex,
  buildPdfPageEvidenceIndexFromPositionedText,
  findPdfFieldEvidence,
  findPdfFieldEvidenceFromQuote,
  mapPdfFieldEvidence,
  normalizePdfEvidenceText,
  extractMappedPdfFieldEvidence,
  isPdfFieldValueSupportedBySource,
} from '../src/lib/preDeclarationPdfEvidence';

const viewportTransform = [1, 0, 0, -1, 0, 500];
const item = (str: string, x: number, y: number, width: number, height = 10) => ({
  str, width, height, transform: [1, 0, 0, 1, x, y],
});

describe('PDF text-layer field evidence', () => {
  it('normalizes Persian and Arabic digits plus Arabic yeh/kaf without changing the displayed quote', () => {
    expect(normalizePdfEvidenceText('شماره كالا ۱۲۳٤٥ ي')).toBe('شماره کالا 12345 ی');
    const page = buildPdfPageEvidenceIndex(2, [item('تاریخ: ۱۴۰۵/۰۵/۰۹', 20, 200, 125)], viewportTransform);
    const match = findPdfFieldEvidence('warehouseReceiptDate', '1405/05/09', [page]);
    expect(match?.pageNumber).toBe(2);
    expect(match?.quotedText).toBe('تاریخ: ۱۴۰۵/۰۵/۰۹');
  });

  it('maps a matched value to the exact PDF text item bounding box', () => {
    const page = buildPdfPageEvidenceIndex(4, [
      item('شماره قبض انبار:', 10, 200, 100),
      item('WH-81', 115, 200, 42),
    ], viewportTransform);
    const match = findPdfFieldEvidence('warehouseReceiptNo', 'WH-81', [page]);
    expect(match).toEqual({
      key: 'warehouseReceiptNo',
      value: 'WH-81',
      quotedText: 'WH-81',
      pageNumber: 4,
      boundingBox: { x: 115, y: 290, width: 42, height: 10 },
      sourceMethod: 'pdf_text',
    });
  });

  it('builds source evidence and bounding boxes from local OCR word positions', () => {
    const page = buildPdfPageEvidenceIndexFromPositionedText(5, [
      { text: 'WH81', box: { x: 510, y: 220, width: 66, height: 22 } },
      { text: '2026', box: { x: 600, y: 220, width: 45, height: 22 } },
    ]);
    const match = findPdfFieldEvidence('warehouseReceiptNo', 'WH81', [page]);
    expect(match?.pageNumber).toBe(5);
    expect(match?.quotedText).toBe('WH81');
    expect(match?.boundingBox).toEqual({ x: 510, y: 220, width: 66, height: 22 });
    expect(match?.sourceMethod).toBe('ocr_word_box');
  });

  it('unions bounding boxes when a field value spans multiple PDF text items', () => {
    const page = buildPdfPageEvidenceIndex(1, [
      item('ANZALI', 30, 210, 45),
      item('PORT', 80, 210, 32),
    ], viewportTransform);
    const match = findPdfFieldEvidence('originCountry', 'ANZALI PORT', [page]);
    expect(match?.quotedText).toBe('ANZALI PORT');
    expect(match?.boundingBox).toEqual({ x: 30, y: 280, width: 82, height: 10 });
  });

  it('returns no evidence when the value is absent or geometry is not available', () => {
    const page = buildPdfPageEvidenceIndex(1, [
      { str: 'NO-BOX', width: 30, height: 10 },
    ], viewportTransform);
    expect(findPdfFieldEvidence('billOfLading', 'MISSING', [page])).toBeNull();
    expect(findPdfFieldEvidence('billOfLading', 'NO-BOX', [page])).toBeNull();
  });

  it('maps an AI page-and-quote citation to real PDF text geometry, not model-supplied coordinates', () => {
    const first = buildPdfPageEvidenceIndex(1, [item('قبض قدیمی WH-10', 20, 200, 125)], viewportTransform);
    const second = buildPdfPageEvidenceIndex(4, [
      item('شماره قبض انبار:', 35, 210, 115),
      item('WH-81', 155, 210, 48),
    ], viewportTransform);
    const match = findPdfFieldEvidenceFromQuote(
      'warehouseReceiptNo', 'WH-81', 'شماره قبض انبار: WH-81', [first, second], 4,
    );
    expect(match?.pageNumber).toBe(4);
    expect(match?.quotedText).toBe('شماره قبض انبار: WH-81');
    expect(match?.boundingBox).toEqual({ x: 35, y: 280, width: 168, height: 10 });
    expect(match?.sourceMethod).toBe('pdf_text');
    expect(findPdfFieldEvidenceFromQuote(
      'warehouseReceiptNo', 'WH-81', 'شماره قبض انبار: WH-81', [first, second], 1,
    )).toBeNull();
  });

  it('maps AI citations to OCR word boxes and rejects quotes that are absent or have no geometry', () => {
    const page = buildPdfPageEvidenceIndexFromPositionedText(2, [
      { text: 'شماره', box: { x: 120, y: 200, width: 45, height: 20 } },
      { text: 'قبض', box: { x: 170, y: 200, width: 35, height: 20 } },
      { text: 'WH-81', box: { x: 210, y: 200, width: 70, height: 20 } },
    ]);
    const match = findPdfFieldEvidenceFromQuote('warehouseReceiptNo', 'WH-81', 'شماره قبض WH-81', [page], 2);
    expect(match?.sourceMethod).toBe('ocr_word_box');
    expect(match?.boundingBox).toEqual({ x: 120, y: 200, width: 160, height: 20 });
    expect(findPdfFieldEvidenceFromQuote('warehouseReceiptNo', 'WH-81', 'NOT PRESENT', [page], 2)).toBeNull();
    const noGeometry = buildPdfPageEvidenceIndex(2, [{ str: 'شماره قبض WH-81' }], viewportTransform);
    expect(findPdfFieldEvidenceFromQuote('warehouseReceiptNo', 'WH-81', 'شماره قبض WH-81', [noGeometry], 2)).toBeNull();
  });

  it('maps every matching extracted field while excluding unsupported or absent values', () => {
    const page = buildPdfPageEvidenceIndex(3, [
      item('Invoice No 8871', 20, 120, 110),
      item('Net weight 2500', 20, 100, 110),
    ], viewportTransform);
    const matches = mapPdfFieldEvidence({ billOfLading: '8871', netWeight: '2500', grossWeight: '', unknown: 'ABC' }, [page]);
    expect(matches.map(match => match.key)).toEqual(['billOfLading', 'netWeight']);
    expect(matches.every(match => match.sourceMethod === 'pdf_text')).toBe(true);
  });
});

describe('laboratory template field mapping', () => {
  it('extracts OCR words only from a field rectangle and preserves the exact Lab selection for the magnifier', () => {
    const result = extractMappedPdfFieldEvidence(
      { field_key: 'warehouseReceiptNo', x: 0.5, y: 0.25, width: 0.3, height: 0.2 },
      2, 1000, 800,
      [
        { text: 'عنوان', box: { x: 30, y: 60, width: 70, height: 20 } },
        { text: 'WH-81', box: { x: 520, y: 230, width: 90, height: 24 } },
        { text: '9999', box: { x: 900, y: 500, width: 50, height: 20 } },
      ],
      'ocr_word_box',
    );
    expect(result?.quotedText).toBe('WH-81');
    expect(result?.pageNumber).toBe(2);
    expect(result?.boundingBox).toEqual({ x: 500, y: 200, width: 300, height: 160 });
    expect(result?.sourceMethod).toBe('ocr_word_box');
  });

  it('supports matching an AI value to a mapped Persian-digit source quote', () => {
    expect(isPdfFieldValueSupportedBySource('1405/05/09', 'تاریخ قبض انبار ۱۴۰۵/۰۵/۰۹')).toBe(true);
    expect(isPdfFieldValueSupportedBySource('WH-82', 'شماره قبض WH-81')).toBe(false);
  });

  it('returns no template evidence when the mapped rectangle has no readable text', () => {
    expect(extractMappedPdfFieldEvidence(
      { field_key: 'warehouseReceiptNo', x: 0.5, y: 0.5, width: 0.2, height: 0.2 },
      1, 500, 500, [{ text: 'other', box: { x: 10, y: 10, width: 20, height: 10 } }], 'pdf_text',
    )).toBeNull();
  });
});

describe('pre-declaration PDF evidence integration', () => {
  const pageSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');
  const apiSource = fs.readFileSync(path.resolve(__dirname, '../worker/pre-declaration-api.ts'), 'utf8');

  it('reads PDF text locally and maps extracted field values to real page locations', () => {
    expect(pageSource).toContain('const textContent=await page.getTextContent()');
    expect(pageSource).toContain('buildPdfPageEvidenceIndex(pageNumber,textContent.items as PdfEvidenceTextItem[],baseViewport.transform)');
    expect(pageSource).toContain('mapPdfFieldEvidence(outputData,pageTextBatch)');
    expect(pageSource).toContain("verificationStatus:'pending'");
    expect(pageSource).toContain("fetch('/api/pdf-recognition/samples'");
    expect(pageSource).toContain('matchRecognitionSamplePage(pageFeatures,documentRecognitionSamples,0.38)');
    expect(pageSource).toContain('extractMappedPdfFieldEvidence(mapping,pageNumber');
    expect(pageSource).toContain('createPdfOcrWorker()');
    expect(pageSource).toContain('buildPdfPageEvidenceIndexFromPositionedText(pageNumber,positionedItems)');
    expect(pageSource).not.toContain('documentRecognitionSamples.length&&!documentOcrUnavailable');
    expect(pageSource).toContain('isPdfFieldValueSupportedBySource(rawValue,item.quotedText)');
  });

  it('stores no-source status without inventing a page or bounding box', () => {
    expect(pageSource).toContain("pageNumber:null,boundingBox:null,sourceMethod:'manual',verificationStatus:'no_source'");
    expect(apiSource).toContain("evidenceStatus==='no_source'");
    expect(apiSource).toContain("method:'manual',status:'no_source'");
  });

  it('persists evidence with the same explicitly selected AI provider', () => {
    expect(pageSource).toContain('provider:aiProvider,evidence:Array.from(evidenceByKey.values())');
    expect(pageSource).toContain('provider:aiProvider,extraction:true');
  });
});
