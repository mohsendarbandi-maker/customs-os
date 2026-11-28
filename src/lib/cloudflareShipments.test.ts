import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudflareShipmentsApi, CloudflareShipmentsApiError } from './cloudflareShipments';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare shipments frontend adapter', () => {
  it('lists shipments through the same-origin D1 Worker endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true, items: [], total: 0, limit: 50, offset: 0,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await cloudflareShipmentsApi.list({ search: 'بارنامه', limit: 50 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/shipments?');
    expect(url).toContain('search=');
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
  });

  it('creates a shipment with the D1 API contract and returns the persisted record', async () => {
    const shipment = { id: 'shipment-1', display_name: 'محموله واقعی' };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true, shipment,
    }), { status: 201, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await cloudflareShipmentsApi.create({
      clientId: 'client-1',
      vesselName: 'کشتی الف',
      cargoCount: 10,
      cargoCountUnit: 'رول',
      netWeightKg: 100,
      grossWeightKg: 110,
      currentStatus: 'draft',
      transportDocumentsStatus: 'not_ready',
      releaseInvoicePaymentStatus: 'unpaid',
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/shipments');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      clientId: 'client-1',
      vesselName: 'کشتی الف',
      cargoCount: 10,
      grossWeightKg: 110,
    });
    expect(result.shipment).toEqual(shipment);
  });

  it('encodes shipment identifiers for updates', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true, shipment: { id: 'shipment/a' },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    await cloudflareShipmentsApi.update('shipment/a', {
      clientId: 'client-1',
      vesselName: 'کشتی الف',
      cargoCount: 10,
      netWeightKg: 100,
      grossWeightKg: 110,
    });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/shipments/shipment%2Fa');
  });

  it('maps a duplicate bill of lading to a Persian message without exposing a raw server error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false, error: 'DUPLICATE_BILL_OF_LADING', shipmentId: 'shipment-existing',
    }), { status: 409, headers: { 'content-type': 'application/json' } })));

    await expect(cloudflareShipmentsApi.create({
      clientId: 'client-1',
      vesselName: 'کشتی الف',
      cargoCount: 10,
      netWeightKg: 100,
      grossWeightKg: 110,
    })).rejects.toMatchObject({
      code: 'DUPLICATE_BILL_OF_LADING',
      shipmentId: 'shipment-existing',
      message: 'این بارنامه با همین کشتیرانی و سال قبلاً ثبت شده است.',
    });
  });

  it('uses a safe generic message for unknown server errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false, error: 'INTERNAL_DATABASE_DETAIL',
    }), { status: 503, headers: { 'content-type': 'application/json' } })));

    await expect(cloudflareShipmentsApi.list()).rejects.toMatchObject({
      message: 'عملیات محموله انجام نشد. لطفاً اطلاعات را بررسی و دوباره تلاش کنید.',
    });
  });

  it('throws a translated network error when fetch cannot reach the Worker', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Failed to fetch')));

    await expect(cloudflareShipmentsApi.list()).rejects.toBeInstanceOf(CloudflareShipmentsApiError);
    await expect(cloudflareShipmentsApi.list()).rejects.toMatchObject({
      message: 'عملیات محموله انجام نشد. لطفاً اطلاعات را بررسی و دوباره تلاش کنید.',
    });
  });
});

  it('loads shipment registration-order options through the shared Cloudflare adapter', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true,
      items: [{ id: 'order-1', client_id: 'client-1', order_number: 'ORD-1', is_closed: false, case_id: null }],
      total: 1, limit: 100, offset: 0,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await cloudflareShipmentsApi.registrationOrders({ limit: 100 });
    expect(fetchMock.mock.calls[0][0]).toContain('/api/shipments/registration-orders?');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
    expect(result.items[0].order_number).toBe('ORD-1');
  });
