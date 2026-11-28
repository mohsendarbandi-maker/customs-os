import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('contextual reminder actions', () => {
  it('does not advertise finance reminders while the finance API is migrating', () => {
    const shipment = read('src/pages/ShipmentFirstPage.tsx');
    const finance = read('src/pages/FinancePage.tsx');
    const shipmentFinance = read('src/pages/FinanceShipmentPage.tsx');
    expect(shipment).not.toContain('AddReminderButton');
    expect(finance).not.toContain('supabase');
    expect(finance).toContain('CloudflareTransferNotice');
    expect(shipmentFinance).not.toContain('supabase');
    expect(shipmentFinance).toContain('CloudflareTransferNotice');
  });

  it('keeps document workflow reminders disabled while the legacy document manager is migrating', () => {
    const documents = read('src/pages/CustomsDocumentManagerPage.tsx');
    expect(documents).not.toContain('supabase');
    expect(documents).not.toContain('AddReminderButton');
    expect(documents).toContain('CloudflareTransferNotice');
  });

  it('defers case-aware reminders until their D1 API exists', () => {
    const cases = read('src/pages/CaseRegistryPage.tsx');
    expect(cases).not.toContain('AddReminderButton');
    expect(cases).toContain('یادآورها در حال انتقال به Cloudflare');
  });

  it('keeps AddReminderButton only in supported reminder surfaces', () => {
    expect(read('src/features/reminders/AddReminderButton.tsx')).toContain('export const AddReminderButton');
    for (const file of ['src/pages/FinancePage.tsx','src/pages/FinanceShipmentPage.tsx','src/pages/CustomsDocumentManagerPage.tsx']) {
      expect(read(file)).not.toContain('AddReminderButton');
    }
  });
});
