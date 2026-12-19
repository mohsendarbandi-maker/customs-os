import {describe,expect,it} from 'vitest';
import {parsePreDeclarationDocumentText,toPreDeclarationExtractionRows} from './preDeclarationLocalExtraction';

describe('pre-declaration local document extraction',()=>{
 it('reads common Persian warehouse receipt fields and normalizes Persian digits',()=>{
  const result=parsePreDeclarationDocumentText([
   'شماره ثبت سفارش: ۱۲۳۴۵۶۷۸۹۰',
   'شماره قبض انبار: ۹۸۷۶۵۴۳۲۱',
   'تاریخ قبض انبار: ۱۴۰۵/۰۹/۲۸',
   'تعداد بسته: ۲۴۰',
   'وزن خالص: ۱۸۵۰۰ KG',
   'وزن ناخالص: ۱۹۲۰۰ KG',
   'کد تعرفه کالا: ۷۲۰۸۳۹۰۰',
   'کد ساتا: SATA-98765',
   'شرح کالا: ورق گرم فولادی',
  ].join('\n'));
  expect(result).toMatchObject({
   regNumber:'1234567890',
   warehouseReceiptNo:'987654321',
   warehouseReceiptDate:'1405/09/28',
   packageCount:'240',
   netWeight:'18500 KG',
   grossWeight:'19200 KG',
   tariffCode:'72083900',
   sataCode:'SATA-98765',
   cargoDescription:'ورق گرم فولادی',
  });
 });
 it('extracts English B/L, invoice, origin and delivery terms',()=>{
  const result=parsePreDeclarationDocumentText([
   'Bill of Lading: ABCD-2026-55',
   'Invoice Amount: USD 125000',
   'Country of Origin: Russian Federation',
   'Delivery Terms: CFR Anzali',
   'Gross Weight: 19,250 MT',
  ].join('\n'));
  expect(result).toMatchObject({
   billOfLading:'ABCD-2026-55',
   invoiceAmount:'USD 125000',
   originCountry:'Russian Federation',
   deliveryTerm:'CFR Anzali',
   grossWeight:'19,250 MT',
  });
 });
 it('stops values at the next field label when PDF text is flattened into one line',()=>{
  const result=parsePreDeclarationDocumentText('شماره قبض انبار: WH-123 تاریخ قبض انبار: ۱۴۰۵/۰۹/۲۸ وزن خالص: ۱۸۵۰۰ KG وزن ناخالص: ۱۹۲۰۰ KG');
  expect(result).toMatchObject({warehouseReceiptNo:'WH-123',warehouseReceiptDate:'1405/09/28',netWeight:'18500 KG',grossWeight:'19200 KG'});
 });
 it('extracts bank branch code, bank name, branch and LC from Persian stage-two text',()=>{
  const result=parsePreDeclarationDocumentText([
   'کد شعبه: 1501254',
   'نام بانک: سپه',
   'شعبه: قدس تبریز',
   'شماره اعتبار اسنادی: ---',
  ].join('\\n'));
  expect(result).toMatchObject({bankBranchCode:'1501254',bankName:'سپه',bankBranch:'قدس تبریز',lcNumber:'---'});
 });
 it('converts parsed values to persistence rows',()=>{
  expect(toPreDeclarationExtractionRows({warehouseReceiptNo:'WH-100'})).toEqual([
   expect.objectContaining({key:'warehouseReceiptNo',value:'WH-100',method:'local-pdf-ocr',confidence:0.55}),
  ]);
 });
});
