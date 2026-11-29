import { describe, expect, it } from 'vitest';
import worker from './index';

const assets = { fetch: async () => new Response('asset fallback') };
const activeSession: { user_id: string; session_id: string; expires_at: string; revoked_at: string | null } = {
  user_id: 'owner-1',
  session_id: 'session-1',
  expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  revoked_at: null,
};

function databaseReturning(row: typeof activeSession | null) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const database = {
    calls,
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async first<T>() {
              calls.push({ sql, values });
              return row as unknown as T | null;
            },
          };
        },
      };
    },
  };
  return database;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('Cloudflare Worker retired Supabase-compatible routes', () => {
  it.each([
    '/auth/v1/token',
    '/rest/v1/clients',
    '/storage/v1/object/private/file.pdf',
    '/realtime/v1/websocket',
    '/functions/v1/ai-assistant',
    '/graphql/v1',
  ])('returns 410 JSON for %s without proxying', async (pathname) => {
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev' + pathname),
      { ASSETS: assets } as never,
    );
    expect(response.status).toBe(410);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      error: 'SERVICE_MOVED',
      message: 'این سرویس منتقل شده است',
    });
  });
});

describe('Cloudflare Worker retired messenger and Edge Function routes', () => {
  it.each([
    '/api/messenger/telegram',
    '/webhooks/messenger/telegram',
    '/api/edge/ai-assistant',
  ])('returns 503 while %s is being migrated', async (pathname) => {
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev' + pathname, { method: 'POST' }),
      { ASSETS: assets } as never,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: 'SERVICE_MIGRATING',
      message: 'در حال انتقال به Cloudflare',
    });
  });
});

describe('Cloudflare Worker WebRTC authentication', () => {
  it('validates the HttpOnly D1 session without a Supabase user endpoint or apikey', async () => {
    const token = 'test-session-token';
    const database = databaseReturning(activeSession);
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/webrtc/ice', {
        headers: { cookie: '__Host-customs_os_session=' + token },
      }),
      {
        ASSETS: assets,
        CUSTOMS_AUTH_DB: database,
      } as never,
    );
    expect(response.status).toBe(200);
    const payload = await response.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean };
    expect(payload.iceServers.some((server) => String(server.urls).includes('stun:'))).toBe(true);
    expect(payload.turn_available).toBe(false);
    expect(database.calls).toHaveLength(1);
    expect(database.calls[0].sql).toContain('FROM customs_admin_sessions');
    expect(database.calls[0].values).toEqual([await sha256Hex(token)]);
  });

  it('rejects a missing session cookie before querying D1', async () => {
    const database = databaseReturning(activeSession);
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/webrtc/ice'),
      {
        ASSETS: assets,
        CUSTOMS_AUTH_DB: database,
      } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('rejects a revoked session even when the cookie is present', async () => {
    const token = 'revoked-session-token';
    const database = databaseReturning({ ...activeSession, revoked_at: new Date().toISOString() });
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/webrtc/ice', {
        headers: { cookie: '__Host-customs_os_session=' + token },
      }),
      {
        ASSETS: assets,
        CUSTOMS_AUTH_DB: database,
      } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(1);
  });

  it('rejects an expired D1 session', async () => {
    const token = 'expired-session-token';
    const database = databaseReturning({ ...activeSession, expires_at: new Date(Date.now() - 1000).toISOString() });
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/webrtc/ice', {
        headers: { cookie: '__Host-customs_os_session=' + token },
      }),
      {
        ASSETS: assets,
        CUSTOMS_AUTH_DB: database,
      } as never,
    );
    expect(response.status).toBe(401);
  });
});

describe('Cloudflare Worker D1 shipments API routing', () => {
  const token = 'shipment-session-token';
  const sessionRow = {
    user_id: 'owner-1',
    session_id: 'session-1',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
  };
  const profileRow = {
    id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: 1, client_id: null,
  };

  function appDatabase(options: { session?: typeof sessionRow | null; profile?: typeof profileRow | null } = {}) {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const database = {
      calls,
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM customs_admin_sessions')) return (options.session === undefined ? sessionRow : options.session) as unknown as T | null;
                if (sql.includes('FROM profiles')) return (options.profile === undefined ? profileRow : options.profile) as unknown as T | null;
                if (sql.includes('COUNT(*) AS total FROM shipments')) return { total: 0 } as T;
                throw new Error('Unexpected first query: ' + sql);
              },
              async all<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM shipments s')) return { results: [] as T[] };
                throw new Error('Unexpected all query: ' + sql);
              },
              async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: unknown[]) { return statements.map(() => ({ success: true })); },
    };
    return database;
  }

  it('requires a valid D1 session before serving the shipment collection', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/shipments'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('routes authenticated shipment reads to the tenant-scoped D1 API', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/shipments', {
        headers: { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, items: [], total: 0 });
    expect(database.calls.some(call => call.sql.includes('FROM profiles') && call.values[0] === 'owner-1')).toBe(true);
    expect(database.calls.some(call => call.sql.includes('s.organization_id=?') && call.values[0] === 'org-1')).toBe(true);
  });

  it('rejects an inactive profile without querying shipment data', async () => {
    const database = appDatabase({ profile: { ...profileRow, is_active: 0 } });
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/shipments', {
        headers: { cookie: '__Host-customs_os_session=' + token },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(403);
    expect(database.calls.some(call => call.sql.includes('FROM shipments'))).toBe(false);
  });
});

describe('Cloudflare Worker D1 cases and shared selector routing', () => {
  const token = 'case-selector-session-token';
  const sessionRow = {
    user_id: 'owner-1',
    session_id: 'session-1',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
  };
  const profileRow = {
    id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: 1, client_id: null,
  };

  function appDatabase() {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const database = {
      calls,
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM customs_admin_sessions')) return sessionRow as unknown as T;
                if (sql.includes('FROM profiles')) return profileRow as unknown as T;
                if (sql.includes('COUNT(*) AS total FROM cases c')) return { total: 0 } as T;
                throw new Error('Unexpected first query: ' + sql);
              },
              async all<T>() {
                calls.push({ sql, values });
                if (
                  sql.includes('FROM clients WHERE organization_id=') ||
                  sql.includes('FROM vessels WHERE organization_id=') ||
                  sql.includes('FROM shipments s LEFT JOIN cases c') ||
                  sql.includes('FROM customs_declarations WHERE organization_id=') ||
                  sql.includes('FROM cases c LEFT JOIN clients cl')
                ) return { results: [] as T[] };
                throw new Error('Unexpected all query: ' + sql);
              },
              async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: unknown[]) { return statements.map(() => ({ success: true })); },
    };
    return database;
  }

  it('requires an authenticated D1 session for the shared case selector', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/case-selector-data'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('serves tenant-scoped clients, vessels, shipments and declarations to the shared selector', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/case-selector-data', {
        headers: { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true, clients: [], vessels: [], shipments: [], declarations: [],
      dataScope: 'authenticated_organization_only',
      checklistStatus: 'not_migrated',
      checklistCompletionVerified: false,
    });
    expect(database.calls.filter(call => call.sql.includes('organization_id=?')).length).toBe(4);
    expect(database.calls.some(call => call.sql.includes('FROM profiles'))).toBe(true);
  });

  it('serves read-only case listing through the Worker D1 route', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/cases?limit=10'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    const authenticated = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/cases?limit=10', {
        headers: { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(authenticated.status).toBe(200);
    expect(await authenticated.json()).toMatchObject({
      ok: true, items: [], total: 0, dataScope: 'authenticated_organization_only', readOnly: true,
    });
  });
});

describe('Cloudflare Worker D1 client CRUD routing', () => {
  const token = 'client-crud-session-token';
  const sessionRow = {
    user_id: 'owner-1',
    session_id: 'session-1',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
  };
  const profileRow = {
    id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: 1, client_id: null,
  };

  function appDatabase() {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const database = {
      calls,
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM customs_admin_sessions')) return sessionRow as unknown as T;
                if (sql.includes('FROM profiles')) return profileRow as unknown as T;
                if (sql.includes('COUNT(*) AS total FROM clients')) return { total: 0 } as T;
                throw new Error('Unexpected first query: ' + sql);
              },
              async all<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM clients WHERE organization_id')) return { results: [] as T[] };
                throw new Error('Unexpected all query: ' + sql);
              },
              async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: unknown[]) { return statements.map(() => ({ success: true })); },
    };
    return database;
  }

  it('requires an authenticated D1 session before listing customers', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/clients'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('lists customers from the shared tenant-scoped D1 binding', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/clients', {
        headers: { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, items: [], total: 0 });
    expect(database.calls.some(call => call.sql.includes('FROM clients WHERE organization_id') && call.values[0] === 'org-1')).toBe(true);
  });
});

describe('Cloudflare Worker D1 registration-order routing', () => {
  const token = 'registration-order-session-token';
  const sessionRow = {
    user_id: 'owner-1',
    session_id: 'session-1',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
  };
  const profileRow = {
    id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: 1, client_id: null,
  };

  function appDatabase() {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const database = {
      calls,
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM customs_admin_sessions')) return sessionRow as unknown as T;
                if (sql.includes('FROM profiles')) return profileRow as unknown as T;
                if (sql.includes('COUNT(*) AS total FROM registration_orders')) return { total: 0 } as T;
                throw new Error('Unexpected first query: ' + sql);
              },
              async all<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM registration_orders ro')) return { results: [] as T[] };
                if (sql.includes('FROM cases WHERE organization_id')) return { results: [] as T[] };
                throw new Error('Unexpected all query: ' + sql);
              },
              async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: unknown[]) { return statements.map(() => ({ success: true })); },
    };
    return database;
  }

  it('requires an authenticated D1 session before listing registration orders', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/registration-orders'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('routes registration orders and case-capacity references through the shared D1 database', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/registration-orders?limit=20', {
        headers: { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' },
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true, items: [], total: 0, cases: [], reconciliation: [],
    });
    expect(database.calls.some(call => call.sql.includes('FROM profiles'))).toBe(true);
    expect(database.calls.some(call => call.sql.includes('FROM registration_orders ro') && call.values[0] === 'org-1')).toBe(true);
    expect(database.calls.some(call => call.sql.includes('FROM cases WHERE organization_id') && call.values[0] === 'org-1')).toBe(true);
  });
});

describe('Cloudflare Worker D1 File Manager routing', () => {
  const token = 'file-manager-session-token';
  const sessionRow = {
    user_id: 'owner-1',
    session_id: 'session-1',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
  };
  const profileRow = {
    id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: 1, client_id: null,
  };

  function appDatabase() {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const database = {
      calls,
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async first<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM customs_admin_sessions')) return sessionRow as unknown as T;
                if (sql.includes('FROM profiles')) return profileRow as unknown as T;
                if (sql.includes('FROM file_manager_files WHERE organization_id=?')) {
                  return {
                    eligible_records: 0, distinct_chat_ids: 0, distinct_connection_ids: 0,
                    chat_id: null, connection_id: null,
                  } as T;
                }
                throw new Error('Unexpected first query: ' + sql);
              },
              async all<T>() {
                calls.push({ sql, values });
                if (sql.includes('FROM file_manager_folders f LEFT JOIN file_manager_files m')) return { results: [] as T[] };
                throw new Error('Unexpected all query: ' + sql);
              },
              async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; },
            };
          },
        };
      },
      async batch(statements: unknown[]) { return statements.map(() => ({ success: true })); },
    };
    return database;
  }

  it('requires an authenticated D1 session before listing File Manager folders', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/file-manager/folders'),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(401);
    expect(database.calls).toHaveLength(0);
  });

  it('serves File Manager folders and aggregate archive status from D1', async () => {
    const database = appDatabase();
    const headers = { cookie: '__Host-customs_os_session=' + token, accept: 'application/json' };
    const folders = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/file-manager/folders', { headers }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(folders.status).toBe(200);
    expect(await folders.json()).toMatchObject({ ok: true, folders: [] });
    const status = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/file-manager/archive-status', { headers }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({
      ok: true, configured: false, sourceRecords: 0, binaryStorage: 'telegram',
    });
    expect(database.calls.some(call => call.sql.includes('FROM file_manager_folders'))).toBe(true);
    expect(database.calls.some(call => call.sql.includes('FROM file_manager_files WHERE organization_id=?'))).toBe(true);
  });

  it('does not report upload success when the Telegram secret is absent', async () => {
    const database = appDatabase();
    const response = await worker.fetch(
      new Request('https://customs-os-migration-preview.workers.dev/api/file-manager/uploads', {
        method: 'POST',
        headers: {
          cookie: '__Host-customs_os_session=' + token,
          'content-type': 'application/pdf',
          'x-file-name': 'test.pdf',
          'x-file-size': '3',
          'idempotency-key': 'upload-test-key',
        },
        body: new Uint8Array([1, 2, 3]),
      }),
      { ASSETS: assets, CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: 'TELEGRAM_NOT_CONFIGURED' });
  });
});
