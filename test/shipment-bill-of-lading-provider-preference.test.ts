import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');

describe('bill-of-lading AI provider preference', () => {
  it('loads per-user preferences and clears the old xAI/Grok choice because it is not Groq', () => {
    expect(source).toContain("'customs-os:shipment-ai-provider:'+profile.id");
    expect(source).toContain('window.localStorage.getItem(aiProviderPreferenceKey)');
    expect(source).toContain("saved==='grok'?'':saved");
    expect(source).toContain("if(saved==='grok')window.localStorage.removeItem(aiProviderPreferenceKey)");
    expect(source).toContain('window.localStorage.setItem(aiProviderPreferenceKey,normalized)');
  });

  it('requires an explicit provider selection before a file can be sent', () => {
    expect(source).toContain("[aiProviderChosen,setAiProviderChosen]=useState(false)");
    expect(source).toContain('<option value="">انتخاب ارائه‌دهندهٔ هوش مصنوعی…</option>');
    expect(source).toContain("setAiProviderChosen(true)");
    expect(source).toContain("disabled={!selectedBillOfLadingId||!!extractingBillOfLadingId||!aiProviderChosen}");
  });

  it('uses the exact selected provider without silent fallback to another service', () => {
    expect(source).toContain("provider:providerOverride||aiProvider||'cloudflare'");
    expect(source).toContain('هیچ ارائه‌دهندهٔ دیگری خودکار استفاده نمی‌شود');
    expect(source).toContain('در حال استخراج با ');
  });

  it('clearly explains the owner-only automatic-analysis switch', () => {
    expect(source).toContain('این کلید فقط برای آزمایش است');
    expect(source).toContain('روشن باشد، بعد از تأیید صفحات');
    expect(source).toContain('خاموش باشد، باید دکمهٔ تحلیل را بزنی');
  });
});
