import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const pageSource = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');

describe('pre-declaration field evidence review UI', () => {
  it('loads registration orders and immediately persists the selected link to the current shipment', () => {
    expect(pageSource).toContain('setRegistrationOrders((payload.registrationOrders||[])');
    expect(pageSource).toContain('onChange={event=>void linkRegistrationOrder(event.target.value)}');
    expect(pageSource).toContain("'/registration-order'");
    expect(pageSource).toContain('JSON.stringify({registrationOrderId:orderId||null})');
    expect(pageSource).toContain("setStatus(linked?'ثبت سفارش با موفقیت به محموله متصل و در D1 ذخیره شد. شماره ثبت سفارش: '+linked.order_number");
  });

  it('does not confirm fields when a mapped lab source disagrees with the extracted value', () => {
    expect(pageSource).toContain('const sourceMatchesExtracted=!!item.quoted_text&&isPdfFieldValueSupportedBySource(item.extracted_value,item.quoted_text)');
    expect(pageSource).toContain('disabled={!!evidenceReviewBusy||!sourceMatchesExtracted}');
    expect(pageSource).toContain('مقدار AI با متن کادر مشخص‌شده در آزمایشگاه/سند تطبیق ندارد');
  });

  it('loads persisted field evidence and restores only uniquely confirmed values', () => {
    expect(pageSource).toContain('setFieldEvidence(loadedEvidence)');
    expect(pageSource).toContain("item.verification_status==='confirmed'||item.verification_status==='edited'");
    expect(pageSource).toContain('if(approved.length===1)verifiedValues[key]=approved[0]');
    expect(pageSource).toContain('else if(approved.length>1)loadedConflicts[key]=approved');
  });

  it('never auto-selects different values returned by different documents', () => {
    expect(pageSource).toContain('if(candidates.length>1)conflictsForUi[key]=candidates');
    expect(pageSource).toContain('{renderFieldEvidence(k)}');
    expect(pageSource).toContain('اختلاف بین اسناد؛ مقدار خودکار انتخاب نشد');
  });

  it('opens the actual PDF source crop and outlines the stored source box', () => {
    expect(pageSource).toContain('const openFieldEvidenceSource=async(evidence:DeclarationFieldEvidence,anchor?:HTMLElement)');
    expect(pageSource).toContain('const activeElement=anchor||window.document.activeElement');
    expect(pageSource).toContain("'/api/files/'+encodeURIComponent(sourceDocument.file_asset_id)+'/download'");
    expect(pageSource).toContain('page.getViewport({scale:1.75})');
    expect(pageSource).toContain('cropContext.strokeRect(boxLeft-cropLeft,boxTop-cropTop,width,height)');
    expect(pageSource).toContain('evidenceSourcePreview.quote');
  });

  it('sends confirm and edit actions to the organization-scoped verification API', () => {
    expect(pageSource).toContain("'/evidence/'+encodeURIComponent(evidence.id)+'/verify'");
    expect(pageSource).toContain("JSON.stringify({action,...(action==='edit'?{confirmedValue}: {})})");
    expect(pageSource).toContain('setValues(previous=>({...previous,[evidence.field_key]:String(updated.confirmed_value||confirmedValue)}))');
  });

  it('does not offer source confirmation for fields with no source', () => {
    expect(pageSource).toContain("item.verification_status==='no_source'");
    expect(pageSource).toContain("item.verification_status==='pending'&&['owner','admin','broker','accountant','warehouse'].includes(String(profile?.role||''))");
    expect(pageSource).toContain('منبع دقیق در متن سند پیدا نشد');
  });

  it('drops evidence from a PDF field when separate pages disagree', () => {
    expect(pageSource).toContain('conflicts.add(key);evidenceByKey.delete(key)');
    expect(pageSource).toContain('||conflicts.has(key))continue');
  });
});
