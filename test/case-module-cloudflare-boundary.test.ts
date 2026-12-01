import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Cloudflare cases module boundary', () => {
  it('uses the D1 case selector as the only data source for case selection', () => {
    const hook = read('../src/hooks/useCaseSelectorData.ts');
    expect(hook).toContain('cloudflareCaseSelectorApi.load()');
    expect(hook).toContain('export type CaseSelectorRow = CloudflareCaseSelectorRow & { display_name: string };');
    expect(hook).toContain("setChecklistStatus('not_migrated')");
    expect(hook).not.toContain('supabase');
  });
  it('keeps the migrated case registry and history on Cloudflare adapters', () => {
    const registry = read('../src/pages/CaseRegistryPage.tsx');
    const history = read('../src/pages/CaseHistoryPage.tsx');
    expect(registry).toContain('useCaseSelectorData');
    expect(registry).not.toContain('AddReminderButton');
    expect(history).toContain('cloudflareCasesApi');
    expect(history).not.toContain('supabase');
  });
  it('disables case operations without migrated APIs instead of making legacy requests', () => {
    const paths = [
      '../src/pages/CaseOperationsPage.tsx',
      '../src/pages/CaseAlertsPage.tsx', '../src/pages/CaseAlertPanel.tsx',
      '../src/pages/CaseDeletePage.tsx', '../src/pages/ShipmentCaseLinkPage.tsx',
      '../src/pages/CaseDocumentManagementPage.tsx',
    ];
    for (const path of paths) {
      const source = read(path);
      expect(source).not.toContain('supabase');
      expect(source).toContain('CloudflareTransferNotice');
    }
    const detail = read('../src/pages/CaseStagePage.tsx');
    expect(detail).not.toMatch(/supabase|@supabase/i);
    expect(detail).toContain('cloudflareCasesApi.list');
    expect(detail).toContain('cloudflareCasesApi.get');
  });
});
