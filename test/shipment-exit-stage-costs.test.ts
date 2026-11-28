import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const exit = fs.readFileSync(path.resolve(__dirname, '../src/pages/ExitPage.tsx'), 'utf8');
const costs = fs.readFileSync(path.resolve(__dirname, '../src/features/finance/ShipmentStageCosts.tsx'), 'utf8');

describe('shipment exit-stage finance migration boundary', () => {
  it('does not expose exit-stage costs until the D1 finance and exit APIs are ready', () => {
    expect(exit).not.toContain('supabase');
    expect(exit).toContain('CloudflareTransferNotice');
    expect(exit).toContain('title="مرحله خروج گمرکی"');
  });

  it('shows an explicit transfer status instead of navigating to a nonfunctional finance form', () => {
    expect(costs).toContain('در حال انتقال به Cloudflare');
    expect(costs).not.toContain('useNavigate');
    expect(costs).not.toContain('supabase');
  });
});
