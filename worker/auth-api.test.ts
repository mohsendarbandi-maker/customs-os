import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleAuthApi, AUTH_SESSION_COOKIE_NAME } from './auth-api';
import { hashPassword } from './auth-password';
import productionWorker from './index';

const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
const syntheticPassword = 'synthetic-only-password-for-auth-api-tests';

interface Fixture {
  credential?: {
    email: string;
    user_id: string;
    verifier: string | null;
    id: string | null;
    organization_id: string | null;
    role: string | null;
    client_id: string | null;
    full_name: string | null;
    phone: string | null;
    is_active: number | boolean | null;
  } | null;
  previousAttempt?: { window_started_at: string; attempts: number } | null;
  session?: { user_id: string; expires_at: string; session_id: string | null; revoked_at: string | null } | null;
}

function makeDb(fixture: Fixture = {}) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
  const db = {
    statements,
    batches,
    prepare(sql: string) {
      const statement: any = {
        sql,
        values: [],
        bind(...values: unknown[]) {
          this.values = values;
          return this;
        },
        async first<T = Record<string, unknown>>() {
          if (sql.includes('SELECT window_started_at, attempts FROM customs_os_auth_login_attempts')) {
            return (fixture.previousAttempt ?? null) as T | null;
          }
          if (sql.includes('SELECT c.email, c.user_id, c.verifier, p.id')) {
            return (fixture.credential ?? null) as T | null;
          }
          if (sql.includes('SELECT user_id, expires_at, session_id, revoked_at FROM customs_admin_sessions')) {
            return (fixture.session ?? null) as T | null;
          }
          if (sql.includes('FROM customs_admin_credentials c JOIN profiles p')) {
            const credential = fixture.credential;
            if (!credential) return null;
            return {
              email: credential.email,
              id: credential.id,
              organization_id: credential.organization_id,
              role: credential.role,
              client_id: credential.client_id,
              full_name: credential.full_name,
              phone: credential.phone,
              is_active: credential.is_active,
            } as T;
          }
          if (sql.includes('INSERT INTO customs_os_auth_login_attempts')) {
            return { attempts: 1, window_started_at: new Date().toISOString() } as T;
          }
          return null;
        },
        async all<T = Record<string, unknown>>() {
          return { results: [] as T[] };
        },
        async run() {
          return { meta: { changes: 1 } };
        },
      };
      statements.push(statement);
      return statement;
    },
    async batch(statementsToRun: Array<{ sql: string; values: unknown[] }>) {
      batches.push(statementsToRun);
      return [];
    },
  };
  return db;
}

function credentialFixture(verifier: string) {
  return {
    email: 'admin@darbandicommercial.ir',
    user_id: 'synthetic-owner-id',
    verifier,
    id: 'synthetic-owner-id',
    organization_id: 'synthetic-organization-id',
    role: 'owner',
    client_id: null,
    full_name: 'Synthetic Test Owner',
    phone: null,
    is_active: 1,
  };
}

function loginRequest(password = syntheticPassword) {
  return new Request('https://' + host + '/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://' + host,
      'content-type': 'application/json',
      accept: 'application/json',
      'cf-connecting-ip': '192.0.2.10',
    },
    body: JSON.stringify({ email: 'admin@darbandicommercial.ir', password }),
  });
}

describe('shared Cloudflare D1 auth API', () => {
  it('rejects plain HTTP before reading D1 or running PBKDF2', async () => {
    const database = makeDb();
    const request = new Request('http://' + host + '/api/auth/login', {
      method: 'POST',
      headers: { origin: 'http://' + host, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@darbandicommercial.ir', password: syntheticPassword }),
    });
    const response = await handleAuthApi(request, database as never);
    expect(response?.status).toBe(426);
    expect(database.statements).toHaveLength(0);
  });

  it('checks IP lockout before reading a verifier', async () => {
    const database = makeDb({
      previousAttempt: {
        window_started_at: new Date(Date.now() - 30_000).toISOString(),
        attempts: 5,
      },
      credential: credentialFixture('must-not-be-read'),
    });
    const response = await handleAuthApi(loginRequest(), database as never);
    expect(response?.status).toBe(429);
    expect(database.statements.some((item) => item.sql.includes('customs_admin_credentials'))).toBe(false);
  });

  it('issues a 12-hour host-only HttpOnly cookie for a synthetic valid password', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const response = await handleAuthApi(loginRequest(), database as never);
    const body = await response!.json() as Record<string, unknown>;

    expect(response?.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect(body.profile).toMatchObject({ role: 'owner', organization_id: 'synthetic-organization-id' });
    const loginLookup = database.statements.find((item) => item.sql.includes('SELECT c.email, c.user_id, c.verifier, p.id'));
    expect(loginLookup?.sql).toContain('NULL AS client_id');
    expect(loginLookup?.sql).toContain('NULL AS phone');
    expect(loginLookup?.sql).not.toContain('p.client_id');
    expect(loginLookup?.sql).not.toContain('p.phone');
    expect(JSON.stringify(body)).not.toContain('verifier');
    expect(JSON.stringify(body)).not.toContain(syntheticPassword);

    const cookie = response!.headers.get('set-cookie') || '';
    expect(cookie).toMatch(/^__Host-customs_os_session=[0-9a-f]{64};/i);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=43200');
    expect(cookie).not.toContain('Domain=');
    expect(database.batches).toHaveLength(1);
    expect(database.batches[0].some((item) => item.sql.includes('INSERT INTO customs_admin_sessions'))).toBe(true);
  });

  it('returns the same response for an unknown account and a wrong password', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const wrongPasswordDb = makeDb({ credential: credentialFixture(verifier) });
    const unknownAccountDb = makeDb({ credential: null });
    const wrong = await handleAuthApi(loginRequest('synthetic-wrong-password'), wrongPasswordDb as never);
    const unknown = await handleAuthApi(loginRequest('synthetic-wrong-password'), unknownAccountDb as never);
    expect(wrong?.status).toBe(401);
    expect(unknown?.status).toBe(401);
    expect(await wrong!.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(await unknown!.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
  });

  it('restores and revokes a session using the one canonical cookie name', async () => {
    const database = makeDb({
      credential: credentialFixture('synthetic-unused-verifier'),
      session: {
        user_id: 'synthetic-owner-id',
        expires_at: '2999-01-01T00:00:00.000Z',
        session_id: 'synthetic-session-id',
        revoked_at: null,
      },
    });
    const cookie = AUTH_SESSION_COOKIE_NAME + '=' + 'a'.repeat(64);
    const sessionRequest = new Request('https://' + host + '/api/auth/session', {
      headers: { cookie, origin: 'https://' + host },
    });
    const session = await handleAuthApi(sessionRequest, database as never);
    const sessionBody = await session!.json() as Record<string, unknown>;
    expect(session?.status).toBe(200);
    expect(sessionBody.authenticated).toBe(true);
    const profileLookup = database.statements.find((item) => item.sql.includes('FROM customs_admin_credentials c JOIN profiles p'));
    expect(profileLookup?.sql).toContain('NULL AS client_id');
    expect(profileLookup?.sql).toContain('NULL AS phone');
    expect(profileLookup?.sql).not.toContain('p.client_id');
    expect(profileLookup?.sql).not.toContain('p.phone');

    const logoutRequest = new Request('https://' + host + '/api/auth/logout', {
      method: 'POST',
      headers: { cookie, origin: 'https://' + host },
    });
    const logout = await handleAuthApi(logoutRequest, database as never);
    expect(logout?.status).toBe(200);
    expect(await logout!.json()).toEqual({ ok: true });
    expect(logout!.headers.get('set-cookie')).toContain(AUTH_SESSION_COOKIE_NAME + '=;');
    expect(database.batches.some((batch) => batch.some((item) => item.sql.includes('DELETE FROM customs_admin_sessions')))).toBe(true);
  });

  it('keeps the browser authentication path on same-origin Cloudflare endpoints only', () => {
    const files = [
      new URL('../src/pages/LoginPage.tsx', import.meta.url),
      new URL('../src/context/AuthContext.tsx', import.meta.url),
      new URL('../src/components/SessionLifecycle.tsx', import.meta.url),
    ];
    const sources = files.map((file) => readFileSync(file, 'utf8'));
    for (const source of sources) {
      expect(source).not.toMatch(/from\\s+['"](?:\.\.\/lib\/supabase|@supabase\/supabase-js)['"]/);
    }
    expect(sources[0]).toContain("fetch('/api/auth/login'");
    expect(sources[1]).toContain("fetch('/api/auth/session'");
    expect(sources[1]).toContain("fetch('/api/auth/logout'");
    expect(sources[2]).toContain("fetch('/api/auth/session'");
  });

  it('wires the same auth API into the production Worker entrypoint', async () => {
    const database = makeDb({
      previousAttempt: {
        window_started_at: new Date().toISOString(),
        attempts: 5,
      },
    });
    const response = await productionWorker.fetch(
      loginRequest(),
      { CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(429);
    expect(database.statements.some((item) => item.sql.includes('customs_admin_credentials'))).toBe(false);
  });
  it('does not expose challenge, proof or public bootstrap endpoints on the main Worker', async () => {
    for (const path of ['/api/auth/challenge', '/api/auth/proof', '/api/auth/bootstrap']) {
      const response = await productionWorker.fetch(
        new Request('https://' + host + path),
        { CUSTOMS_AUTH_DB: makeDb() } as never,
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'AUTH_ROUTE_NOT_FOUND' });
    }
  });

});
