import { describe, expect, it } from 'vitest';
import stagingWorker from './migration-staging';
import { hashPassword } from './auth-password';

const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
const cookieName = '__Host-customs_os_session';
const syntheticPassword = 'synthetic-only-password-for-worker-tests';

interface CredentialFixture {
  email: string;
  user_id: string;
  verifier: string;
  id: string;
  organization_id: string;
  role: string;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  is_active: number;
}

interface DbOptions {
  credential?: CredentialFixture | null;
  previousAttempt?: { window_started_at: string; attempts: number } | null;
  session?: { user_id: string; expires_at: string; session_id: string | null; revoked_at: string | null } | null;
}

function makeDb(options: DbOptions = {}) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
  const credential = options.credential === undefined ? null : options.credential;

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
            return (options.previousAttempt ?? null) as T | null;
          }
          if (sql.includes('INSERT INTO customs_os_auth_login_attempts')) {
            return { attempts: 1, window_started_at: new Date().toISOString() } as T;
          }
          if (sql.includes('SELECT c.email, c.user_id, c.verifier, p.id')) {
            return (credential ?? null) as T | null;
          }
          if (sql.includes('SELECT user_id, expires_at, session_id, revoked_at FROM customs_admin_sessions')) {
            return (options.session ?? null) as T | null;
          }
          if (sql.includes('FROM customs_admin_credentials c JOIN profiles p')) {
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

const makeEnv = (database: ReturnType<typeof makeDb>) => ({
  MIGRATION_DB: database,
  MIGRATION_ENVIRONMENT: 'staging',
  PRODUCTION_DATA_IMPORTED: 'false',
} as never);

function loginRequest(email = 'admin@darbandicommercial.ir', password = syntheticPassword) {
  return new Request('https://' + host + '/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://' + host,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
}

function credentialFixture(verifier: string): CredentialFixture {
  return {
    email: 'admin@darbandicommercial.ir',
    user_id: 'synthetic-owner-user-id',
    verifier,
    id: 'synthetic-owner-user-id',
    organization_id: 'synthetic-organization-id',
    role: 'owner',
    client_id: null,
    full_name: 'Synthetic Test Owner',
    phone: null,
    is_active: 1,
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('D1 administrator login contract', () => {
  it('rejects plaintext HTTP before accessing credentials or running PBKDF2', async () => {
    const database = makeDb({ credential: null });
    const response = await stagingWorker.fetch(
      new Request('http://' + host + '/api/auth/login', {
        method: 'POST',
        headers: {
          origin: 'http://' + host,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email: 'admin@darbandicommercial.ir', password: syntheticPassword }),
      }),
      makeEnv(database),
    );

    expect(response.status).toBe(426);
    expect(await response.json()).toEqual({ error: 'HTTPS_REQUIRED' });
    expect(database.statements.some((item) => item.sql.includes('customs_admin_credentials'))).toBe(false);
  });

  it('accepts a synthetic correct password and issues a 12-hour __Host HttpOnly session cookie', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const response = await stagingWorker.fetch(loginRequest(), makeEnv(database));
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect((body.profile as Record<string, unknown>).role).toBe('owner');

    const cookie = response.headers.get('set-cookie') || '';
    expect(cookie).toMatch(/^__Host-customs_os_session=[0-9a-f]{64};/i);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=43200');
    expect(cookie).not.toContain('Domain=');

    expect(database.batches).toHaveLength(1);
    const sessionInsert = database.batches[0].find((item) => item.sql.includes('INSERT INTO customs_admin_sessions'));
    expect(sessionInsert).toBeDefined();
    const rawToken = cookie.match(/^__Host-customs_os_session=([0-9a-f]{64})/i)?.[1];
    const storedTokenHash = sessionInsert?.values[0];
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken || ''));
    expect(storedTokenHash).toBe(hex(new Uint8Array(digest)));
    expect(storedTokenHash).not.toBe(rawToken);
    expect(sessionInsert?.values[1]).toBe('synthetic-owner-user-id');
  });

  it('returns the same response for a wrong synthetic password and a missing user', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const wrongPasswordDb = makeDb({ credential: credentialFixture(verifier) });
    const missingUserDb = makeDb({ credential: null });

    const wrongPassword = await stagingWorker.fetch(
      loginRequest('admin@darbandicommercial.ir', 'synthetic-wrong-password'),
      makeEnv(wrongPasswordDb),
    );
    const missingUser = await stagingWorker.fetch(
      loginRequest('unknown-admin@darbandicommercial.ir', 'synthetic-wrong-password'),
      makeEnv(missingUserDb),
    );

    expect(wrongPassword.status).toBe(401);
    expect(missingUser.status).toBe(401);
    expect(await wrongPassword.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(await missingUser.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
  });

  it('checks an active IP lockout before reading a verifier or computing the KDF', async () => {
    const database = makeDb({
      credential: credentialFixture('deliberately-not-read'),
      previousAttempt: {
        window_started_at: new Date().toISOString(),
        attempts: 5,
      },
    });
    const response = await stagingWorker.fetch(loginRequest(), makeEnv(database));
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(429);
    expect(body.error).toBe('RATE_LIMITED');
    expect(database.statements.some((item) => item.sql.includes('SELECT c.email, c.user_id, c.verifier, p.id'))).toBe(false);
  });

  it('rejects and deletes a synthetic expired session without looking up a credential', async () => {
    const database = makeDb({
      session: {
        user_id: 'synthetic-expired-user-id',
        expires_at: '2000-01-01T00:00:00.000Z',
        session_id: 'synthetic-expired-session',
        revoked_at: null,
      },
    });
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/api/auth/session', {
        headers: { cookie: cookieName + '=' + 'a'.repeat(64) },
      }),
      makeEnv(database),
    );
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toEqual({ authenticated: false });
    expect(database.statements.some((item) => item.sql.includes('DELETE FROM customs_admin_sessions'))).toBe(true);
    expect(database.statements.some((item) => item.sql.includes('FROM customs_admin_credentials c JOIN profiles p'))).toBe(false);
  });

  it('restores a synthetic active D1 session and profile from the HttpOnly cookie', async () => {
    const database = makeDb({
      credential: credentialFixture('synthetic-session-verifier'),
      session: {
        user_id: 'synthetic-owner-user-id',
        expires_at: '2999-01-01T00:00:00.000Z',
        session_id: 'synthetic-active-session',
        revoked_at: null,
      },
    });
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/api/auth/session', {
        headers: { cookie: cookieName + '=' + 'b'.repeat(64) },
      }),
      makeEnv(database),
    );
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect((body.profile as Record<string, unknown>).id).toBe('synthetic-owner-user-id');
    const profileLookup = database.statements.find((item) => item.sql.includes('FROM customs_admin_credentials c JOIN profiles p'));
    expect(profileLookup?.sql).toContain('NULL AS client_id');
    expect(profileLookup?.sql).toContain('NULL AS phone');
    expect(profileLookup?.sql).not.toContain('p.client_id');
    expect(profileLookup?.sql).not.toContain('p.phone');
  });
  it('revokes the synthetic current session and clears the single __Host cookie on logout', async () => {
    const database = makeDb({
      credential: credentialFixture('synthetic-session-verifier'),
      session: {
        user_id: 'synthetic-owner-user-id',
        expires_at: '2999-01-01T00:00:00.000Z',
        session_id: 'synthetic-logout-session',
        revoked_at: null,
      },
    });
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/api/auth/logout', {
        method: 'POST',
        headers: {
          origin: 'https://' + host,
          cookie: cookieName + '=' + 'c'.repeat(64),
        },
      }),
      makeEnv(database),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cookie = response.headers.get('set-cookie') || '';
    expect(cookie).toContain('__Host-customs_os_session=;');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=0');
    expect(database.batches).toHaveLength(1);
    expect(database.batches[0].some((item) => item.sql.includes('DELETE FROM customs_admin_sessions'))).toBe(true);
  });

  it('does not expose challenge, proof or public bootstrap endpoints on Staging', async () => {
    for (const path of ['/api/auth/challenge', '/api/auth/proof', '/api/auth/bootstrap']) {
      const response = await stagingWorker.fetch(
        new Request('https://' + host + path),
        makeEnv(makeDb()),
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'AUTH_ROUTE_NOT_FOUND' });
    }
  });

});
