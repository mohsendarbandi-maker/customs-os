import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ExitPage.tsx'), 'utf8');

describe('shipment exit-stage finance migration boundary', () => {
  it('does not expose exit-stage costs until the D1 finance and exit APIs are ready', () => {
    expect(source).not.toContain('supabase');
    expect(source).not.toContain('ShipmentStageCosts');
    expect(source).toContain('CloudflareTransferNotice');
    expect(source).toContain('title="مرحله خروج گمرکی"');
  });
});
