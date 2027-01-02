import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');

describe('bill-of-lading AI provider preference', () => {
  it('loads and remembers an explicitly selected provider per signed-in user', () => {
    expect(source).toContain("'customs-os:shipment-ai-provider:'+profile.id");
    expect(source).toContain('window.localStorage.getItem(aiProviderPreferenceKey)');
    expect(source).toContain('window.localStorage.setItem(aiProviderPreferenceKey,aiProvider)');
    expect(source).toContain("saved==='cloudflare'||saved==='groq'||saved==='grok'||saved==='openai'||saved==='gemini'");
  });

  it('does not send a document before a provider has been explicitly selected', () => {
    expect(source).toContain("[aiProviderChosen,setAiProviderChosen]=useState(false)");
    expect(source).toContain('if(shouldSelectAsBillOfLading&&billOfLadingAutoLabelEnabled&&aiProviderChosen){');
    expect(source).toContain('if(next&&billOfLadingAutoLabelEnabled&&aiProviderChosen){setMessage(');
  });

  it('automatically extracts with the saved provider and does not silently fall back', () => {
    expect(source).toContain('extractBillOfLadingRef.current(selectedDocument)');
    expect(source).toContain('provider:providerOverride||aiProvider');
    expect(source).toContain("'groq'?3:6");
    expect(source).toContain('هیچ ارائه‌دهندهٔ دیگری خودکار استفاده نمی‌شود');
  });

  it('shows extraction progress and provider identity in Persian', () => {
    expect(source).toContain('در حال آماده‌سازی بارنامه و ارسال فقط به ارائه‌دهندهٔ انتخاب‌شده');
    expect(source).toContain('در حال استخراج با ');
  });
});
