import { describe, expect, it } from 'vitest';
import { parseDeclarationSmartPaste } from './declarationSmartPaste';

describe('declaration Smart Paste', () => {
  it('parses the Stage 3 example and normalizes its Jalali date and route', () => {
    const parsed = parseDeclarationSmartPaste([
      'فولاد ماهان تبريز  -  81 رول',
      '',
      'شماره کوتاژ : 38788551',
      '',
      'تاریخ کوتاژ : 1405/10/3',
      '',
      'رنگ مسیر : RED   ارزیاب  3',
      '',
      'شناسه : 204001174110500008100017246464',
      '',
      'مبلغ : 83083117099',
    ].join('\n'));

    expect(parsed).toMatchObject({
      shipmentLabel: 'فولاد ماهان تبریز',
      packageCount: '81',
      packageUnit: 'رول',
      kottajNumber: '38788551',
      jalaliDate: '1405/10/03',
      customsPath: 'red',
      evaluatorNumber: '3',
      paymentReference: '204001174110500008100017246464',
      totalDutiesIrr: '83083117099',
    });
  });

  it('accepts Persian digits, Arabic text variants, and Persian path colors', () => {
    const parsed = parseDeclarationSmartPaste([
      'شماره کوتاژ: ۳۸۷۸۸۵۵۱',
      'تاریخ کوتاژ: ۱۴۰۵/۱۰/۳',
      'رنگ مسیر: زرد ارزیاب: ۲',
      'شناسه پرداخت: ۱۲۳۴۵۶۷۸۹',
      'مبلغ گمرکی: ۸۳۰۸۳۱۱۷۰۹۹',
    ].join('\n'));

    expect(parsed).toMatchObject({
      kottajNumber: '38788551',
      jalaliDate: '1405/10/03',
      customsPath: 'yellow',
      evaluatorNumber: '2',
      paymentReference: '123456789',
      totalDutiesIrr: '83083117099',
    });
  });

  it('does not apply an invalid date or infer values from unrelated labels', () => {
    const parsed = parseDeclarationSmartPaste([
      'شناسه محموله: 123456',
      'تاریخ کوتاژ: 1405/13/45',
      'یادداشت: مبلغ 500',
    ].join('\n'));

    expect(parsed.jalaliDate).toBe('');
    expect(parsed.paymentReference).toBe('');
    expect(parsed.totalDutiesIrr).toBe('');
  });
});
