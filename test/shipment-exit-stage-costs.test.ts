import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const exit = fs.readFileSync(path.resolve(__dirname, '../src/pages/ExitPage.tsx'), 'utf8');
const costs = fs.readFileSync(path.resolve(__dirname, '../src/features/finance/ShipmentStageCosts.tsx'), 'utf8');

describe('shipment exit-stage finance migration boundary', () => {
  it('uses the D1 exit API and delegates final readiness to the Worker', () => {
    expect(exit).not.toMatch(/supabase|@supabase/i);
    expect(exit).toContain('cloudflareDeclarationExitApi.get');
    expect(exit).toContain('cloudflareDeclarationExitApi.setExitItem');
    expect(exit).toContain('cloudflareDeclarationExitApi.complete');
    expect(exit).toContain('شرایط قانونی');
  });

  it('shows an explicit transfer status instead of navigating to a nonfunctional finance form', () => {
    expect(costs).toContain('در حال انتقال به Cloudflare');
    expect(costs).not.toContain('useNavigate');
    expect(costs).not.toContain('supabase');
  });
});
