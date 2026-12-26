import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const stage1 = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');
const stage2 = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');

describe('source preview icons in customs operation stages 1 and 2', () => {
  it('adds source preview controls beside the stage 1 shipment fields', () => {
    expect(stage1).toContain('const renderShipmentFieldSourceButton=');
    expect(stage1).toContain("renderShipmentFieldSourceButton('billOfLading','شماره بارنامه',form.billOfLading)");
    expect(stage1).toContain("renderShipmentFieldSourceButton('vesselName','نام کشتی',form.vessel)");
    expect(stage1).toContain("renderShipmentFieldSourceButton('gross','وزن ناخالص',form.gross)");
    expect(stage1).toContain("renderShipmentFieldSourceButton('regNumber','شماره ثبت سفارش'");
    expect(stage1).toContain("renderShipmentFieldSourceButton('transportDocumentsStatus'");
    expect(stage1).toContain("renderShipmentFieldSourceButton('releaseInvoicePaymentStatus'");
    expect(stage1).toContain('onClick={()=>void openShipmentFieldSource(fieldKey,fieldLabel,value)}');
    expect(stage1).toContain('shipmentFieldSourcePreview&&');
  });

  it('finds a matching real PDF text item and refuses to fabricate a source box', () => {
    expect(stage1).toContain('buildPdfPageEvidenceIndex(pageNumber,content.items as PdfEvidenceTextItem[],viewport.transform)');
    expect(stage1).toContain('findPdfFieldEvidence(fieldKey,value,[index])');
    expect(stage1).toContain('مقدار این فیلد در لایه متنی PDF پیدا نشد');
    expect(stage1).toContain('cropContext.strokeRect(left-cropLeft,top-cropTop,width,height)');
  });

  it('uses the existing evidence-backed PDF crop for the stage 2 icon beside each field', () => {
    expect(stage2).toContain('const renderFieldSourceIcon=(fieldKey:string,fieldLabel:string)=>');
    expect(stage2).toContain('{renderFieldSourceIcon(k,l)}');
    expect(stage2).toContain('if(!source)return;');
    expect(stage2).toContain('void openFieldEvidenceSource(source)');
    expect(stage2).toContain('if(previewOpen){setEvidenceSourcePreview(null);return;}');
    expect(stage2).toContain("aria-label={'پیش‌نمایش منبع '+fieldLabel}");
  });

  it('keeps source icons disabled when no page, bounds or downloadable source exists', () => {
    expect(stage2).toContain('item.field_key===fieldKey&&item.document_id&&item.page_number&&item.bounding_box_json');
    expect(stage2).toContain('docs.some(document=>document.id===item.document_id&&document.source===item.document_source&&!!document.file_asset_id)');
    expect(stage2).toContain('const canOpen=!!source');
    expect(stage2).toContain('disabled={!canOpen||!!evidenceReviewBusy}');
    expect(stage1).toContain('disabled={!hasValue||shipmentFieldSourceLoading}');
  });
});
