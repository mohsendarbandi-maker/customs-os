import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPdfPageEvidenceIndex,
  findPdfFieldEvidence,
  mapPdfFieldEvidence,
  normalizePdfEvidenceText,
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

describe('pre-declaration PDF evidence integration', () => {
  const pageSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');
  const apiSource = fs.readFileSync(path.resolve(__dirname, '../worker/pre-declaration-api.ts'), 'utf8');

  it('reads PDF text locally and maps extracted field values to real page locations', () => {
    expect(pageSource).toContain('const textContent=await page.getTextContent()');
    expect(pageSource).toContain('buildPdfPageEvidenceIndex(pageNumber,textContent.items as PdfEvidenceTextItem[],baseViewport.transform)');
    expect(pageSource).toContain('mapPdfFieldEvidence(response.data,pageTextBatch)');
    expect(pageSource).toContain("verificationStatus:'pending'");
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
