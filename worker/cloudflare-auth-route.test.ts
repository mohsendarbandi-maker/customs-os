import { describe, expect, it } from 'vitest';
import {
  handleCloudflareAuthRoute,
  isCloudflareAuthRoute,
} from './cloudflare-auth-route';

describe('Cloudflare authentication Worker route boundary', () => {
  it('matches only the dedicated /api/auth namespace', () => {
    expect(isCloudflareAuthRoute('/api/auth')).toBe(true);
    expect(isCloudflareAuthRoute('/api/auth/login')).toBe(true);
    expect(isCloudflareAuthRoute('/api/auth/devices/abc')).toBe(true);
    expect(isCloudflareAuthRoute('/api/authentication')).toBe(false);
    expect(isCloudflareAuthRoute('/api/messenger/send')).toBe(false);
  });

  it('does not intercept unrelated application API requests', async () => {
    const request = new Request('https://darbandicommercial.ir/api/shipments');
    await expect(
      handleCloudflareAuthRoute(request, new URL(request.url), {}),
    ).resolves.toBeNull();
  });

  it('fails closed until both a dedicated D1 binding and Worker secret exist', async () => {
    const request = new Request('https://darbandicommercial.ir/api/auth/session');
    const response = await handleCloudflareAuthRoute(
      request,
      new URL(request.url),
      {},
    );
    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({
      ok: false,
      error: 'AUTH_NOT_CONFIGURED',
    });
  });

  it('accepts the existing CUSTOMS_ADMIN_PASSWORD secret as the one-time bootstrap password alias', async () => {
    const db = {
      prepare() {
        return {
          bind() { return this; },
          async first() { return null; },
          async all() { return { results: [] }; },
          async run() { return { meta: { changes: 0 } }; },
        };
      },
      async batch() { return []; },
    };
    const request = new Request('https://darbandicommercial.ir/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        'content-type': 'application/json',
        'cf-connecting-ip': '192.0.2.10',
      },
      body: JSON.stringify({}),
    });
    const response = await handleCloudflareAuthRoute(
      request,
      new URL(request.url),
      {
        CUSTOMS_AUTH_DB: db,
        AUTH_PEPPER: 'ab'.repeat(32),
        CUSTOMS_ADMIN_PASSWORD: 'existing-admin-secret',
      },
    );
    expect(response?.status).toBe(401);
    expect(await response?.json()).toMatchObject({
      ok: false,
      error: 'INVALID_CREDENTIALS',
    });
  });
});
