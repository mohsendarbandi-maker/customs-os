import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare cases module migration boundary', () => {
  const hook = read('src/hooks/useCaseSelectorData.ts');
  const selectorApi = read('src/lib/cloudflareCaseSelector.ts');
  const casesApi = read('src/lib/cloudflareCases.ts');
  const registry = read('src/pages/CaseRegistryPage.tsx');
  const history = read('src/pages/CaseHistoryPage.tsx');
  const caseDetail = read('src/pages/CaseStagePage.tsx');
  const transfer = read('src/components/CloudflareTransferNotice.tsx');

  it('uses only the D1 case selector API and does not retain a Supabase fallback', () => {
    expect(hook).toContain('cloudflareCaseSelectorApi.load()');
    expect(hook).not.toContain('supabase');
    expect(hook).not.toContain('isCloudflareMode');
    expect(selectorApi).toContain("fetch('/api/case-selector-data'");
    expect(selectorApi).toContain('checklistStatus:');
  });

  it('keeps the case registry and history on their read-only D1 APIs', () => {
    const stageDefinition = registry.split('\n').find(line => line.includes('const stage=')) || '';
    expect(registry).toContain('useCaseSelectorData');
    expect(registry).not.toContain('AddReminderButton');
    expect(registry).toContain('یادآورها در حال انتقال به Cloudflare');
    expect(stageDefinition).not.toContain("finance_status==='closed'");
    expect(history).toContain('cloudflareCasesApi.list');
    expect(history).toContain('cloudflareCasesApi.history');
    expect(history).not.toContain('supabase');
    expect(casesApi).toContain("'/api/cases/' + encodeURIComponent(id) + '/history'");
  });

  it('uses D1 for case detail and shows notices only for unported case operations', () => {
    expect(caseDetail).not.toMatch(/supabase|@supabase/i);
    expect(caseDetail).toContain('cloudflareCasesApi.list');
    expect(caseDetail).toContain('cloudflareCasesApi.get');
    for (const path of [
      'src/pages/CaseOperationsPage.tsx',
      'src/pages/CaseAlertsPage.tsx',
      'src/pages/ShipmentCaseLinkPage.tsx',
      'src/pages/CaseAlertPanel.tsx',
      'src/pages/CaseDeletePage.tsx',
    ]) {
      const source = read(path);
      expect(source).not.toContain('supabase');
      expect(source).toContain('CloudflareTransferNotice');
    }
    expect(transfer).toContain('در حال انتقال به Cloudflare');
  });

  it('does not expose raw backend error codes to case users', () => {
    expect(selectorApi).toContain('دریافت اطلاعات انتخاب پرونده از Cloudflare ناموفق بود');
    expect(casesApi).toContain('دریافت اطلاعات پرونده از Cloudflare ناموفق بود');
    expect(selectorApi).not.toContain('ناموفق بود: ' + ' + code');
    expect(casesApi).not.toContain('ناموفق بود: ' + ' + code');
  });
});
