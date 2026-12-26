import { describe, expect, it } from 'vitest';
import { matchRecognitionSamplePage, type DocumentPageFeatures, type RecognitionSample } from '../src/lib/pdfRecognition';

const features = (tokens: string[]): DocumentPageFeatures => ({
  tokens,
  anchors: [],
  numericShapes: [],
  textLength: tokens.join(' ').length,
});

const sample = (
  id: string,
  documentType: string,
  fieldMappings: NonNullable<RecognitionSample['field_mappings']>,
): RecognitionSample => ({
  id,
  document_type: documentType,
  sample_name: id,
  source_filename: 'sample-anonymized.pdf',
  page_count: 1,
  features: { version: 1, pages: [features([
    'warehouse', 'receipt', 'customs', 'goods', 'quantity', 'weight',
    'gross', 'net', 'date', 'number', 'origin', 'country', 'invoice',
    'description', 'package', 'consignee', 'declaration', 'office',
  ])] },
  field_mappings: fieldMappings,
});

const mapping = (fieldKey: string, x: number) => ({
  id: fieldKey,
  field_key: fieldKey,
  page_number: 1,
  x,
  y: 0.1,
  width: 0.2,
  height: 0.04,
});

describe('anonymized PDF recognition matching', () => {
  it('matches token-only samples after sensitive numeric anchors are removed', () => {
    const saved = sample('receipt-a', 'warehouse_receipt', [mapping('warehouseReceiptNo', 0.1)]);
    const candidate = features([
      'warehouse', 'receipt', 'customs', 'goods', 'quantity', 'weight',
      'gross', 'net', 'date', 'number', 'origin', 'country', 'invoice',
      'description', 'package', 'consignee', 'declaration',
    ]);

    const match = matchRecognitionSamplePage(candidate, [saved], 0.38);
    expect(match?.sample.id).toBe('receipt-a');
    expect(match?.samplePageNumber).toBe(1);
    expect(match?.sample.field_mappings?.[0].field_key).toBe('warehouseReceiptNo');
  });

  it('merges complementary maps from duplicate examples of the same form page', () => {
    const candidate = features([
      'warehouse', 'receipt', 'customs', 'goods', 'quantity', 'weight',
      'gross', 'net', 'date', 'number', 'origin', 'country', 'invoice',
      'description', 'package', 'consignee', 'declaration', 'office',
    ]);
    const first = sample('receipt-a', 'warehouse_receipt', [
      mapping('warehouseReceiptNo', 0.1),
      mapping('warehouseReceiptDate', 0.4),
    ]);
    const second = sample('receipt-b', 'warehouse_receipt', [
      mapping('grossWeight', 0.7),
    ]);

    const match = matchRecognitionSamplePage(candidate, [first, second], 0.38);
    expect(match).not.toBeNull();
    expect(match?.sample.field_mappings?.map(item => item.field_key).sort()).toEqual([
      'grossWeight',
      'warehouseReceiptDate',
      'warehouseReceiptNo',
    ]);
  });

  it('refuses equally similar pages from different page numbers or document types', () => {
    const pageOne = sample('multi', 'warehouse_receipt', [mapping('warehouseReceiptNo', 0.1)]);
    const multiPage: RecognitionSample = {
      ...pageOne,
      page_count: 2,
      features: { ...pageOne.features, pages: [features(pageOne.features.pages![0].tokens), features(pageOne.features.pages![0].tokens)] },
      field_mappings: [mapping('warehouseReceiptNo', 0.1), { ...mapping('warehouseReceiptDate', 0.6), page_number: 2 }],
    };
    const identicalCandidate = features(pageOne.features.pages![0].tokens);
    expect(matchRecognitionSamplePage(identicalCandidate, [multiPage], 0.38)).toBeNull();

    const otherType = sample('invoice', 'commercial_invoice', [mapping('invoiceAmount', 0.2)]);
    expect(matchRecognitionSamplePage(identicalCandidate, [pageOne, otherType], 0.38)).toBeNull();
  });
});
