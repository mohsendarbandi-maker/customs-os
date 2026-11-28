import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

describe('declaration and customs workflow Cloudflare migration boundary', () => {
  const pages = [
    'src/pages/DeclarationRegistrationPage.tsx',
    'src/pages/DeclarationChecklistPage.tsx',
    'src/pages/DeclarationOperationsChecklistPage.tsx',
    'src/pages/OperationsPage.tsx',
    'src/pages/PreDeclarationPage.tsx',
    'src/pages/ExitPage.tsx',
    'src/pages/ValuationPage.tsx',
    'src/pages/DutiesCalculationPage.tsx',
    'src/pages/PermitRulesPage.tsx',
  ];

  it('does not ship legacy Supabase reads or writes on declaration and permit pages', () => {
    for (const page of pages) {
      const source = read(page);
      expect(source, page).not.toMatch(/supabase|@supabase/i);
    }
  });

  it('shows a transfer notice for every declaration operation without a D1 transaction API', () => {
    for (const page of pages) {
      const source = read(page);
      expect(source, page).toContain('CloudflareTransferNotice');
      expect(source, page).toContain('در حال انتقال');
    }
  });

  it('does not present valuation, duties, or permit-rule mutations as available', () => {
    for (const page of [
      'src/pages/ValuationPage.tsx',
      'src/pages/DutiesCalculationPage.tsx',
      'src/pages/PermitRulesPage.tsx',
    ]) {
      const source = read(page);
      expect(source, page).not.toMatch(/\.rpc\(|\.insert\(|\.update\(|\.delete\(/);
      expect(source, page).toContain('موقتاً غیرفعال است');
    }
  });
});
