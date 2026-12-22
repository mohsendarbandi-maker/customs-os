import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source=fs.readFileSync(path.resolve(__dirname,'../src/pages/PreDeclarationPage.tsx'),'utf8');
const api=fs.readFileSync(path.resolve(__dirname,'../worker/pre-declaration-api.ts'),'utf8');
const extraction=fs.readFileSync(path.resolve(__dirname,'../src/lib/preDeclarationLocalExtraction.ts'),'utf8');
const registrationOrderDate=fs.readFileSync(path.resolve(__dirname,'../src/lib/preDeclarationRegistrationDate.ts'),'utf8');
const textExtraction=fs.readFileSync(path.resolve(__dirname,'../src/lib/documentTextExtraction.ts'),'utf8');
const documentsPage=fs.readFileSync(path.resolve(__dirname,'../src/pages/CustomsDocumentManagerPage.tsx'),'utf8');

describe('stage 2 document extraction on Cloudflare D1',()=>{
 it('uses the D1 session API for shipment, office, document and registration-order bootstrap',()=>{
  expect(source).toContain('/api/pre-declaration/');
  expect(source).toContain('?registrationOrderNo=');
  expect(api).not.toContain('registration_order_id=COALESCE');
  expect(source).toContain('Cloudflare D1');
  expect(source).not.toContain("from '../lib/supabase'");
  expect(source).not.toContain('supabase.');
  expect(api).toContain('FROM customs_offices WHERE (organization_id IS NULL OR organization_id=?)');
  expect(api).toContain('FROM shipment_documents d WHERE d.shipment_id=? AND d.organization_id=?');
  expect(api).toContain('FROM registration_orders');
 });
 it('uses a Jalali issue date and always fills an empty bill of lading from stage 1',()=>{
  expect(source).toContain("['regDate','تاریخ ثبت سفارش']");
  expect(source).toContain('resolveRegistrationOrderDate(linkedOrder?.order_date,saved?.registration_order_date_shamsi)');
  expect(source).toContain('regDate:serverOrderDate');
  expect(source).toContain('resolveRegistrationOrderDate(registrationOrderDateRef.current,previous.regDate)');
  expect(registrationOrderDate).toContain('new Date(Date.UTC(year, month - 1, day))');
  expect(registrationOrderDate).toContain("Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn'");
  expect(source).toContain("تاریخ ثبت سفارش: '+v('regDate')");
  expect(source).toContain('billOfLading:previous.billOfLading||s.bill_of_lading_no||');
 });
 it('downloads Telegram-archived binaries through the D1-authenticated Worker endpoint and analyzes them with Cloudflare AI',()=>{
  expect(source).toContain('const processDocs=docs.filter(d=>Boolean(d.file_asset_id))');
  expect(source).toContain("'/api/files/'+encodeURIComponent(d.file_asset_id)+'/download'");
  expect(source).toContain("fetch('/api/ai'");
  expect(source).toContain("credentials:'same-origin'");
  expect(source).toContain('provider:aiProvider');
  expect(source).toContain('formSchema:schema');
  expect(source).toContain('pdfjsLib.getDocument');
  expect(source).toContain('pageBatch.length===(PDF_DOCUMENT_WORKFLOW_V2_ENABLED?1:6)');
  expect(source).toContain('document_images:pageBatch');
  expect(source).not.toContain('extractDocumentText(file,setStatus)');
  expect(source).not.toContain('ai-assistant');
  expect(source).not.toContain('supabase.storage');
 });
 it('uses self-hosted Persian/English OCR assets prepared by pretest and prebuild',()=>{
  expect(textExtraction).toContain("new URL('/ocr/worker.min.js', window.location.origin)");
  expect(textExtraction).toContain('langPath: ocrAssetBase');
  expect(textExtraction).toContain('corePath: ocrAssetBase');
 });
 it('persists extraction status and field rows in D1 for both canonical and legacy documents',()=>{
  expect(source).toContain("status:'processing'");
  expect(source).toContain("status:'completed'");
  expect(api).toContain('UPDATE shipment_documents SET extraction_status');
  expect(api).toContain('UPDATE customs_documents SET extraction=');
  expect(api).toContain('INSERT INTO shipment_document_extractions');
  expect(api).toContain('DELETE FROM shipment_document_extractions WHERE organization_id=? AND shipment_id=? AND document_id=? AND field_key=?');
 });

 it('loads and manages uploaded shipment documents through D1 and Telegram only',()=>{
  expect(documentsPage).toContain('/api/shipments?limit=200&offset=0');
  expect(documentsPage).toContain('/api/pre-declaration/');
  expect(documentsPage).toContain('downloadCloudflareFileManagerFile');
  expect(documentsPage).toContain('uploadCloudflareFileManagerFile');
  expect(documentsPage).toContain('extractDocumentText');
  expect(documentsPage).toContain('/documents/');
  expect(documentsPage).not.toContain("from '../lib/supabase'");
  expect(documentsPage).not.toContain('supabase.');
  expect(documentsPage).not.toContain('supabase.storage');
 });
 it('provides a D1-backed field-to-source preview and per-document learned schemas when enabled',()=>{
  expect(source).toContain('loadCloudflarePdfRecognitionSamples');
  expect(source).toContain('sample.features?.fieldMappings');
  expect(source).toContain('documentSchema');
  expect(source).toContain('openExtractionSource');
  expect(source).toContain('downloadCloudflareFileManagerFile');
  expect(source).toContain('row.page_number||1');
  expect(api).toContain('FROM shipment_document_extractions WHERE organization_id=? AND shipment_id=?');
 });
 it('parses Persian and English receipt labels without overwriting manually entered values',()=>{
  expect(extraction).toContain('warehouseReceiptNo');
  expect(extraction).toContain('billOfLading');
  expect(source).toContain('if(usable(incoming[key])&&!usable(merged[key]))merged[key]=incoming[key]');
 });
});
