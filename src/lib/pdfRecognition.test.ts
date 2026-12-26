import { anonymizeDocumentPageFeatures } from './pdfRecognition';
import { describe, expect, it } from 'vitest';
import {
  buildDocumentPageFeatures,
  buildDocumentPageFeaturesFromText,
  estimateJpegBytesFromSamples,
  normalizeRecognitionText,
  recognizeDocumentPage,
  matchRecognitionSamplePage,
  scoreRecognitionSample,
} from './pdfRecognition';

describe('PDF document recognition features', () => {
  it('normalizes Persian characters and Persian/Arabic digits', () => {
    expect(normalizeRecognitionText('كالاى ۱۲۳٤٥')).toContain('کالای 12345');
  });

  it('extracts tokens, numeric patterns and normalized text positions', () => {
    const features = buildDocumentPageFeatures([
      { str: 'قبض انبار', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'شماره ۱۲۳۴۵۶', transform: [1, 0, 0, 1, 300, 250] },
    ], 600, 800);
    expect(features.tokens).toContain('قبض');
    expect(features.numericShapes).toContain('digits_6');
    expect(features.anchors[0].x).toBeCloseTo(100 / 600);
    expect(features.anchors[0].y).toBeCloseTo(1 - 700 / 800);
  });

  it('builds OCR-based features from local OCR text and word boxes', () => {
    const features = buildDocumentPageFeaturesFromText('مانیفست الکترونیک', [
      { text: 'مانیفست', bbox: { x0: 10, y0: 20, x1: 100, y1: 40 }, confidence: 90 },
    ], 200, 400);
    expect(features.tokens).toContain('مانیفست');
    expect(features.anchors[0].x).toBeCloseTo(55 / 200);
  });

  it('scores document samples from words and page layout', () => {
    const expected = buildDocumentPageFeatures([
      { str: 'مانیفست الکترونیک گمرکی', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'شماره سفر کشتی 12345', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    const actual = buildDocumentPageFeatures([
      { str: 'مانیفست الکترونیک گمرکی', transform: [1, 0, 0, 1, 104, 698] },
      { str: 'شماره سفر کشتی 98765', transform: [1, 0, 0, 1, 242, 282] },
    ], 600, 800);
    const sample = { id: 'sample-1', document_type: 'مانیفست الکترونیک', sample_name: 'نمونه', source_filename: 'sample.pdf', page_count: 1, features: { pages: [expected] } };
    expect(scoreRecognitionSample(actual, sample)).toBeGreaterThan(0.6);
    expect(recognizeDocumentPage(actual, [sample])?.documentType).toBe('مانیفست الکترونیک');
  });

  it('returns the matched template page so mapped rectangles can be applied to a live page', () => {
    const expected = buildDocumentPageFeatures([
      { str: 'قبض انبار گمرکی شماره', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'تاریخ صدور سند', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    const candidate = buildDocumentPageFeatures([
      { str: 'قبض انبار گمرکی شماره', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'تاریخ صدور سند', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    const sample = {
      id: 'receipt-sample', document_type: 'warehouse_receipt', sample_name: 'نمونه',
      source_filename: 'sample.pdf', page_count: 2,
      features: { pages: [expected, expected] },
      field_mappings: [
        { field_key: 'warehouseReceiptNo', page_number: 1, x: 0.1, y: 0.2, width: 0.2, height: 0.05 },
        { field_key: 'warehouseReceiptNo', page_number: 2, x: 0.1, y: 0.2, width: 0.2, height: 0.05 },
      ],
    };
    const match = matchRecognitionSamplePage(candidate, [sample]);
    expect(match?.sample.id).toBe('receipt-sample');
    expect(match?.samplePageNumber).toBe(1);
    expect(match?.confidence).toBeGreaterThanOrEqual(0.9);
    expect(matchRecognitionSamplePage(candidate, [sample], 1.01)).toBeNull();
  });

  it('rejects weak or ambiguous matches rather than applying the wrong mapped field boxes', () => {
    const featuresA = buildDocumentPageFeatures([
      { str: 'قبض انبار رسمی شماره', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'اطلاعات سند گمرکی', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    const featuresB = buildDocumentPageFeatures([
      { str: 'قبض انبار رسمی شماره', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'اطلاعات سند گمرکی', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    const mappedSample = (id: string, page: typeof featuresA) => ({
      id, document_type: 'warehouse_receipt', sample_name: 'نمونه', source_filename: 'sample.pdf',
      page_count: 1, features: { pages: [page] },
      field_mappings: [{ field_key: 'warehouseReceiptNo', page_number: 1, x: 0.1, y: 0.2, width: 0.2, height: 0.05 }],
    });
    const exactCandidate = buildDocumentPageFeatures([
      { str: 'قبض انبار رسمی شماره', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'اطلاعات سند گمرکی', transform: [1, 0, 0, 1, 240, 280] },
    ], 600, 800);
    expect(matchRecognitionSamplePage(exactCandidate, [mappedSample('a', featuresA), mappedSample('b', featuresB)])).toBeNull();
    const unrelated = buildDocumentPageFeatures([{ str: 'بارنامه کشتی خارجی', transform: [1, 0, 0, 1, 20, 20] }], 600, 800);
    expect(matchRecognitionSamplePage(unrelated, [mappedSample('a', featuresA)])).toBeNull();
  });

  it('provides a conservative three-point preflight size estimate', () => {
    const estimate = estimateJpegBytesFromSamples(
      [{ bytes: 10_000, area: 100 }, { bytes: 12_000, area: 100 }, { bytes: 11_000, area: 100 }],
      [100, 100, 100],
      1_000,
    );
    expect(estimate.expected).toBe(33_000);
    expect(estimate.low).toBeLessThan(estimate.expected);
    expect(estimate.high).toBeGreaterThan(estimate.expected);
  });
});


describe('recognition sample anonymization', () => {
  it('removes user-provided names and amount tokens while preserving safe layout words', () => {
    const source = {
      tokens: ['قبض', 'انبار', 'ACME', 'Ltd', '1250000', 'WH-22', '2026/07/31', 'user@example.com'],
      anchors: [
        { token: 'ACME', x: 0.1, y: 0.2, weight: 1 },
        { token: 'شماره', x: 0.2, y: 0.3, weight: 1 },
        { token: 'WH-22', x: 0.3, y: 0.4, weight: 1 },
      ],
      numericShapes: ['digits_7', 'date'],
      textLength: 900,
    };
    const masked = anonymizeDocumentPageFeatures(source, ['ACME Ltd', '1250000']);
    expect(masked.tokens).toEqual(['قبض', 'انبار']);
    expect(masked.anchors.map(item => item.token)).toEqual(['شماره']);
    expect(masked.numericShapes).toEqual([]);
    expect(masked.textLength).toBe(900);
  });

  it('drops numeric identifiers and never changes the source feature object', () => {
    const source = {
      tokens: ['بارنامه', '12345678', 'کالا'],
      anchors: [{ token: '12345678', x: 0.4, y: 0.5, weight: 1 }],
      numericShapes: ['digits_8'],
      textLength: 30,
    };
    const masked = anonymizeDocumentPageFeatures(source, []);
    expect(masked.tokens).toEqual(['بارنامه', 'کالا']);
    expect(masked.anchors).toEqual([]);
    expect(masked.numericShapes).toEqual([]);
    expect(source.tokens).toContain('12345678');
  });
});
