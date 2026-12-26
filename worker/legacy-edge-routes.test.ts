import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

const origin = 'https://darbandicommercial.ir';
const token = 'a'.repeat(64);
const vesselHtml = [
  '<html><body><h1>TEST VESSEL</h1>',
  '<p>IMO / MMSI 1234567 / 123456789</p>',
  '<p>Latitude: 31.1234 Longitude: 50.5678</p>',
  '<p>Speed 12 Knots Course 90 deg</p>',
  '</body></html>',
].join('');

const hashToken = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

class Statement {
  private values: unknown[] = [];
  constructor(private readonly sql: string, private readonly expectedHash: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() {
    if (this.sql.includes('FROM customs_admin_sessions') && this.values[0] === this.expectedHash) {
      return {
        user_id: 'test-owner',
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        session_id: 'test-session',
        revoked_at: null,
      } as T;
    }
    if (this.sql.includes('FROM customs_admin_user_credentials c JOIN profiles p')) {
      return {
        email: 'owner@example.invalid',
        id: 'test-owner',
        organization_id: 'test-org',
        role: 'owner',
        client_id: null,
        full_name: 'Test Owner',
        phone: null,
        is_active: 1,
      } as T;
    }
    return null;
  }
  async all<T>() { return { results: [] as T[] }; }
  async run() { return { meta: { changes: 0 } }; }
}

const makeEnv = async () => {
  const expectedHash = await hashToken(token);
  const db = { prepare: (sql: string) => new Statement(sql, expectedHash) };
  return { CUSTOMS_AUTH_DB: db } as unknown as Parameters<typeof worker.fetch>[1];
};

afterEach(() => vi.unstubAllGlobals());

describe('production Worker legacy vessel function cutover routes', () => {
  it('rejects cross-origin calls before D1 authentication or external requests', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env = { CUSTOMS_AUTH_DB: { prepare: () => { throw new Error('D1 must not be queried'); } } } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request(origin + '/api/edge/vessel-multi-source', {
      method: 'POST',
      headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: JSON.stringify({ imo: '1234567' }),
    }), env);
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires a D1 session before looking up vessel data', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env = { CUSTOMS_AUTH_DB: { prepare: () => ({ bind() { return this; }, async first() { return null; } }) } } as unknown as Parameters<typeof worker.fetch>[1];
    const response = await worker.fetch(new Request(origin + '/api/edge/vessel-multi-source', {
      method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: JSON.stringify({ imo: '1234567' }),
    }), env);
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves the preserved multi-source contract through the authenticated D1 route', async () => {
    const env = await makeEnv();
    const fetchMock = vi.fn(async () => new Response(vesselHtml, { status: 200, headers: { 'content-type': 'text/html' } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await worker.fetch(new Request(origin + '/api/edge/vessel-multi-source', {
      method: 'POST',
      headers: {
        origin,
        'sec-fetch-site': 'same-origin',
        cookie: '__Host-customs_os_session=' + token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ imo: '1234567' }),
    }), env);
    const payload = await response.json() as { imo: string; selected: { sourceCount: number } | null };
    expect(response.status).toBe(200);
    expect(payload.imo).toBe('1234567');
    expect(payload.selected?.sourceCount).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});


describe('retired Supabase-compatible routes', () => {
  it('returns 410 for all legacy database/auth endpoints without outbound requests', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env = await makeEnv();
    const paths = [
      '/auth/v1/health',
      '/rest/v1/',
      '/storage/v1/',
      '/realtime/v1/',
      '/functions/v1/unknown',
      '/graphql/v1',
    ];
    for (const path of paths) {
      const response = await worker.fetch(new Request(origin + path), env);
      expect(response.status, path).toBe(410);
      expect(await response.json()).toMatchObject({ error: 'SERVICE_MOVED' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not forward deprecated edge-function or messenger paths to an external service', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env = await makeEnv();
    const edge = await worker.fetch(new Request(origin + '/api/edge/ai-assistant', {
      method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: '{}',
    }), env);
    expect(edge.status).toBe(410);
    const messenger = await worker.fetch(new Request(origin + '/api/messenger/connections', {
      headers: { origin, 'sec-fetch-site': 'same-origin' },
    }), env);
    expect(messenger.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses only D1 for WebRTC session authentication', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const env = await makeEnv();
    const response = await worker.fetch(new Request(origin + '/api/webrtc/ice'), env);
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
