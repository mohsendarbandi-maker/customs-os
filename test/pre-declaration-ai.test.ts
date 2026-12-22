import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/pages/PreDeclarationPage.tsx', import.meta.url), 'utf8');

describe('Stage 2 warehouse receipt AI extraction', () => {
  it('uses the authenticated Cloudflare AI endpoint and exposes the same providers as Stage 1', () => {
    expect(page).toContain("fetch('/api/ai'");
    expect(page).toContain("credentials:'same-origin'");
    expect(page).toContain("useState<'cloudflare'|'grok'|'openai'|'gemini'>('cloudflare')");
    expect(page).toContain('provider:aiProvider');
    expect(page).toContain('formSchema:activeExtractionSchema');
    expect(page).toContain("filter(field=>field.stage==='pre_declaration')");
    expect(page).toContain('استخراج هوشمند قبض انبار');
  });

  it('reads source documents from the existing Telegram archive and renders scanned PDFs in bounded batches', () => {
    expect(page).toContain("fetch('/api/files/'+encodeURIComponent(d.file_asset_id)+'/download'");
    expect(page).toContain("pdfjsLib.getDocument");
    expect(page).toContain('pdf.numPages>48');
    expect(page).toContain('pageBatch.length===6');
    expect(page).toContain('document_images:pageBatch');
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
