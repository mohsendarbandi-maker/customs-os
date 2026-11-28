import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('finance module Cloudflare migration boundary', () => {
  const sources = [
    'src/pages/FinancePage.tsx',
    'src/pages/FinanceShipmentPage.tsx',
    'src/pages/CustomsAccountingVoucherPage.tsx',
    'src/pages/CustomsAccountingVoucherPrintPage.tsx',
    'src/pages/PaymentRequestPrintPage.tsx',
    'src/features/finance/ShipmentCostsPanel.tsx',
    'src/pages/EnterpriseERPPage.tsx',
  ];

  it('removes Supabase from finance pages and panels until equivalent D1 APIs exist', () => {
    for (const path of sources) {
      const source = read(path);
      expect(source, path).not.toContain('supabase');
      if (path !== 'src/pages/EnterpriseERPPage.tsx') {
        expect(source, path).toContain('CloudflareTransferNotice');
      }
    }
  });

  it('does not send stage-cost buttons into disabled finance screens', () => {
    const stageCosts = read('src/features/finance/ShipmentStageCosts.tsx');
    expect(stageCosts).not.toContain('useNavigate');
    expect(stageCosts).not.toContain('supabase');
    expect(stageCosts).toContain('در حال انتقال به Cloudflare');
  });

  it('keeps financial calculations and validation helpers available without a backend dependency', () => {
    for (const path of [
      'src/lib/finance.ts',
      'src/features/finance/shipmentCosts.ts',
      'src/lib/financeReceiptExtraction.ts',
    ]) {
      expect(read(path), path).not.toContain('supabase');
    }
  });

  it('does not fabricate financial dashboard metrics or link users into unavailable finance operations', () => {
    const erp = read('src/pages/EnterpriseERPPage.tsx');
    expect(erp).toContain('آمار مالی فعلاً نمایش داده نمی‌شود');
    expect(erp).toContain('در حال انتقال');
    expect(erp).not.toMatch(/supabase|finance_invoices|finance_payments/);
    expect(erp).not.toContain('stats.shipments');
    expect(erp).not.toContain('setStats');
  });
});
