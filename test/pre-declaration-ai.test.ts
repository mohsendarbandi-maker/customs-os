import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/pages/PreDeclarationPage.tsx', import.meta.url), 'utf8');

describe('Stage 2 warehouse receipt AI extraction', () => {
  it('uses the authenticated Cloudflare AI endpoint and exposes the same providers as Stage 1', () => {
    expect(page).toContain("fetch('/api/ai'");
    expect(page).toContain("credentials:'same-origin'");
    expect(page).toContain("const aiProvider='cloudflare' as const");
    expect(page).toContain('Cloudflare AI · پردازش رایگان');
    expect(page).not.toContain('Grok · xAI');
    expect(page).not.toContain('Google Gemini');
    expect(page).not.toContain('<option value="openai">');
    expect(page).toContain('provider:aiProvider');
    expect(page).toContain('formSchema:schema');
    expect(page).toContain('استخراج هوشمند قبض انبار');
  });

  it('reads source documents from the existing Telegram archive and renders scanned PDFs in bounded batches', () => {
    expect(page).toContain("fetch('/api/files/'+encodeURIComponent(d.file_asset_id)+'/download'");
    expect(page).toContain("pdfjsLib.getDocument");
    expect(page).toContain('pdf.numPages>48');
    expect(page).toContain('pageBatch.length===6');
    expect(page).toContain('document_images:pageBatch');
  });

  it('loads warehouse receipt lab maps and applies them without making OCR depend on a successful template match', () => {
    expect(page).toContain("fetch('/api/pdf-recognition/samples'");
    expect(page).toContain('const documentRecognitionSamples=normalizedDocumentType');
    expect(page).toContain('matchRecognitionSamplePage(pageFeatures,documentRecognitionSamples,0.38)');
    expect(page).toContain('extractMappedPdfFieldEvidence(mapping,pageNumber,baseViewport.width,baseViewport.height,positionedItems,mappedSourceMethod)');
    expect(page).toContain("documentOcrWorker=await createPdfOcrWorker()");
    expect(page).toContain("mappedSourceMethod='ocr_word_box'");
    expect(page).toContain('const needsLocalOcr=pageFeatures.tokens.length<4||!pageEvidenceIndex.normalizedText');
    expect(page).not.toContain('if(documentRecognitionSamples.length&&!documentOcrUnavailable&&');
    expect(page).toContain('buildPdfPageEvidenceIndexFromPositionedText(pageNumber,positionedItems)');
    expect(page).toContain("evidenceByKey.set(key,{...compatibleMapped,value:String(rawValue).trim(),verificationStatus:'pending'})");
  });

  it('uses labeled local PDF/OCR text for source-backed fields before asking AI to fill remaining fields', () => {
    expect(page).toContain('const localValues=parsePreDeclarationDocumentText(pageSourceText)');
    expect(page).toContain('findPdfFieldEvidence(key,localValue,[pageEvidenceIndex])');
    expect(page).toContain("verificationStatus:'pending'");
    expect(page).toContain('متن قابل جست‌وجوی همان صفحات (PDF متن‌دار یا OCR محلی)');
    expect(page).toContain('localSourceFieldCount');
    expect(page).toContain('localOcrPageCount');
  });

  it('preserves local evidence when the AI provider is unavailable', () => {
    expect(page).toContain("let aiUnavailableMessage=''");
    expect(page).toContain('if(!aiUnavailableMessage)');
    expect(page).toContain('هوش مصنوعی در دسترس نبود؛ مقادیر قابل استناد PDF/OCR محلی حفظ شدند.');
    expect(page).toContain('aiUnavailableMessage||');
  });

  it('does not auto-fill fields when AI values disagree with lab rectangles or multiple mapped pages', () => {
    expect(page).toContain('const templateFieldConflicts:Record<string,string[]>={}');
    expect(page).toContain('conflicts.add(key);delete outputData[key]');
    expect(page).toContain("incoming[key]=''");
    expect(page).toContain('مقدار در کادر آزمایشگاه: ');
  });

  it('saves extraction evidence to D1 but only fills blank form fields without auto-saving the pre-declaration', () => {
    expect(page).toContain("status:'processing'");
    expect(page).toContain("status:'completed'");
    expect(page).toContain("status:'failed'");
    expect(page).toContain("fields:rows,result:parsed");
    expect(page).toContain('if(usable(incoming[key])&&!usable(merged[key]))merged[key]=incoming[key]');
    expect(page).toContain("setValues(merged)");
    const extraction = page.slice(page.indexOf('const extractAll=async'), page.indexOf('const applyPaste='));
    expect(extraction).not.toContain("fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{method:'POST'");
  });
});
