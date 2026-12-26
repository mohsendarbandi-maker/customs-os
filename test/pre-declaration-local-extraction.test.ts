import { describe, expect, it } from 'vitest';
import { parsePreDeclarationDocumentText } from '../src/lib/preDeclarationLocalExtraction';

describe('deterministic Stage 2 PDF/OCR field extraction', () => {
  it('reads Persian warehouse receipt labels and normalizes Persian/Arabic digits', () => {
    const values = parsePreDeclarationDocumentText([
      'شماره قبض انبار: ۱۲۳۴۵۶',
      'تاریخ قبض انبار: ۱۴۰۵/۰۵/۰۹',
      'تعداد بسته: ۲۴',
      'شرح کالا: ورق فولادی گرم نوردیده',
      'وزن خالص: ۱۲۵۰۰',
      'وزن ناخالص: ۱۲۸۰۰',
    ].join('\n'));

    expect(values.warehouseReceiptNo).toBe('123456');
    expect(values.warehouseReceiptDate).toBe('1405/05/09');
    expect(values.packageCount).toBe('24');
    expect(values.cargoDescription).toBe('ورق فولادی گرم نوردیده');
    expect(values.netWeight).toBe('12500');
    expect(values.grossWeight).toBe('12800');
  });

  it('reads values placed on the line after a printed label', () => {
    const values = parsePreDeclarationDocumentText([
      'شماره قبض انبار',
      '۸۸۷۷۶۶',
      'تاریخ قبض انبار',
      '۱۴۰۵/۰۵/۰۹',
      'کشور مبدأ',
      'چین',
    ].join('\n'));

    expect(values.warehouseReceiptNo).toBe('887766');
    expect(values.warehouseReceiptDate).toBe('1405/05/09');
    expect(values.originCountry).toBe('چین');
  });

  it('does not invent values when a field label or value is absent', () => {
    expect(parsePreDeclarationDocumentText('فقط متن آزاد بدون فیلدهای شناخته‌شده')).toEqual({});
    expect(parsePreDeclarationDocumentText('شماره قبض انبار:')).not.toHaveProperty('warehouseReceiptNo');
  });
});
