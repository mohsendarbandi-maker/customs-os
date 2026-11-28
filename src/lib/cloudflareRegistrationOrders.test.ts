import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudflareRegistrationOrdersApi } from './cloudflareRegistrationOrders';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare registration orders frontend adapter', () => {
  it('uses the D1 Worker endpoint with same-origin credentials for listing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: true, items: [], reconciliation: [], total: 0, limit: 100, offset: 0,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await cloudflareRegistrationOrdersApi.list({ limit: 100 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/api/registration-orders?');
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
  });

  it('does not expose unknown backend error codes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false, error: 'INTERNAL_DATABASE_DETAIL',
    }), { status: 500, headers: { 'content-type': 'application/json' } })));
    await expect(cloudflareRegistrationOrdersApi.list()).rejects.toMatchObject({
      message: 'عملیات ثبت سفارش انجام نشد. لطفاً بعداً دوباره تلاش کنید.',
    });
  });
});
