import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare registration orders module migration', () => {
  const page = read('src/pages/RegistrationOrdersPage.tsx');
  const api = read('src/lib/cloudflareRegistrationOrders.ts');
  const worker = read('worker/registration-orders-api.ts');
  const shipmentForm = read('src/pages/ShipmentFirstPage.tsx');
  const shipmentPanel = read('src/components/StagingShipmentsPanel.tsx');
  const adapterTests = read('src/lib/cloudflareRegistrationOrders.test.ts');
  const allocationRules = read('src/lib/registrationOrderAllocations.ts');
  const orderLookup = read('src/lib/registrationOrderLookup.ts');

  it('keeps registration-order management and external allocations on D1', () => {
    expect(page).not.toContain('supabase');
    for (const action of ['list', 'create', 'update', 'setClosed', 'listExternalAllocations', 'createExternalAllocation', 'updateExternalAllocation']) {
      expect(page).toContain('cloudflareRegistrationOrdersApi.' + action);
    }
    expect(api).toContain("'/api/registration-orders?'");
    expect(api).toContain('/external-allocations');
    expect(worker).toContain('handleRegistrationOrdersApi');
    expect(worker).toContain('validateOrderCapacity');
    expect(worker).toContain('validateAllocationCapacity');
    expect(worker).toContain('audit');
    expect(adapterTests).toContain('cloudflareRegistrationOrdersApi');
    expect(allocationRules).not.toContain('supabase');
    expect(orderLookup).not.toContain('supabase');
  });

  it('uses registration orders from the shared Cloudflare shipment adapter in the shipment form', () => {
    expect(shipmentPanel).toContain('cloudflareShipmentsApi.registrationOrders');
    expect(shipmentPanel).not.toContain('supabase');
    expect(shipmentForm).not.toContain("supabase.from('registration_orders')");
  });

  it('maps unknown errors to a safe Persian message', () => {
    expect(api).toContain('عملیات ثبت سفارش انجام نشد. لطفاً بعداً دوباره تلاش کنید.');
    expect(api).not.toContain("'عملیات ثبت سفارش انجام نشد: ' + code");
  });
});
