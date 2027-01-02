import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');
const upload = fs.readFileSync(path.resolve(__dirname, '../src/lib/cloudflareFileManager.ts'), 'utf8');

describe('stage 1 bill-of-lading PDF selection and AI', () => {
  it('keeps auto-analysis off by default and owner-only on Cloudflare production', () => {
    expect(source).toContain("profile?.role==='owner'&&isCloudflareD1AuthHost()");
    expect(source).toContain("params.get('flag')");
    expect(source).toContain("requestedFlag==='bol-autolabel'");
    expect(source).not.toContain('VITE_FEATURE_SHIPMENT_BILL_OF_LADING_AUTOLABEL');
    expect(source).toContain('isBillOfLadingFlagOwner&&<label');
    expect(source).toContain('حالت آزمایشی: تحلیل خودکار');
  });

  it('opens a page selector for multi-page PDFs before staging the bill of lading', () => {
    expect(source).toContain('pdf.numPages');
    expect(source).toContain('setPdfPageSelection({sourceFile:file,pageCount,thumbnails,selectedPages:[]})');
    expect(source).toContain('انتخاب صفحات بارنامه');
    expect(source).toContain('تأیید صفحات و ساخت بارنامه');
    expect(source).not.toContain('accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" multiple className="hidden" onChange={e=>{const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value=\'\';uploadStagedShipmentDocuments(files);}}');
  });

  it('preserves the full source PDF and stages only selected pages as the bill of lading', () => {
    expect(source).toContain("displayName:'اصل کامل — '+sourceFile.name");
    expect(source).toContain('createSelectedPdfPages(sourceFile,selectedPages)');
    expect(source).toContain("documentType:'BILL_OF_LADING'");
    expect(source).toContain('pageNumberMap:selection.pageNumberMap');
    expect(source).toContain('صفحات انتخاب‌نشده از فایل اصلی حذف نمی‌شوند');
    expect(source).toContain('uploadedBy:item.uploadedBy,extractedFields:item.extractedFields,pageNumberMap:item.pageNumberMap');
    expect(upload).toContain("'X-File-Name': encodeURIComponent(file.name)");
  });

  it('sends at most three selected PDF pages per AI request and tracks original page numbers', () => {
    expect(source).toContain('pageBatch.length===3');
    expect(source).toContain('pageNumberMap?.[pageNumber-1]||pageNumber');
    expect(source).toContain('pageBatch.map(item=>item.page_number).join');
  });

  it('never sends a document until the user deliberately chooses an AI provider', () => {
    expect(source).toContain("[aiProviderChosen,setAiProviderChosen]=useState(false)");
    expect(source).toContain("disabled={!selectedBillOfLadingId||!!extractingBillOfLadingId||!aiProviderChosen}");
    expect(source).toContain('تا آن زمان هیچ صفحه‌ای برای هیچ سرویس هوش مصنوعی ارسال نمی‌شود.');
    expect(source).toContain('value="groq">Groq · Qwen 3.8 27B');
    expect(source).toContain("saved==='grok'?'':saved");
    expect(source).toContain("if(saved==='grok')window.localStorage.removeItem(aiProviderPreferenceKey)");
  });

  it('does not auto-save shipment fields after AI extraction', () => {
    expect(source).toContain('هیچ محموله‌ای خودکار ذخیره نمی‌شود');
    expect(source).toContain('پس از تطبیق با اصل سند، دکمه ذخیره را بزن.');
  });
});
