import { describe, expect, it } from 'vitest';
import stagingWorker from './migration-staging';
import { hashPassword } from './auth-password';
import { createCloudflareLoginProof } from '../src/lib/cloudflareLoginProof';

const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
const cookieName = '__Host-customs_os_session';
const syntheticPassword = 'synthetic-only-password-for-worker-tests';
const email = 'admin@darbandicommercial.ir';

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

interface ChallengeFixture {
  challenge_id: string;
  user_id: string | null;
  email_normalized: string;
  purpose: string;
  challenge_hash: string;
  ip_hash: string;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

interface DbOptions {
  credential?: CredentialFixture | null;
  previousAttempt?: { window_started_at: string; attempts: number } | null;
  session?: { user_id: string; expires_at: string; session_id: string | null; revoked_at: string | null } | null;
}

function makeDb(options: DbOptions = {}) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
  const challenges = new Map<string, ChallengeFixture>();
  const credential = options.credential === undefined ? null : options.credential;

  const db = {
    statements,
    batches,
    challenges,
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
          if (sql.includes('SELECT COUNT(*) AS count FROM customs_os_auth_challenges')) {
            const ipHash = String(this.values[0] ?? '');
            const since = String(this.values[1] ?? '');
            return {
              count: [...challenges.values()].filter((row) => row.ip_hash === ipHash && row.created_at > since).length,
            } as T;
          }
          if (sql.includes('SELECT c.email, c.user_id, c.verifier, p.id')) {
            return (credential ?? null) as T | null;
          }
          if (sql.includes('FROM customs_os_auth_challenges WHERE challenge_id = ?')) {
            return (challenges.get(String(this.values[0])) ?? null) as T | null;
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
          if (sql.includes('INSERT INTO customs_os_auth_login_attempts')) {
            return { attempts: 1, window_started_at: new Date().toISOString() } as T;
          }
          return null;
        },
        async all<T = Record<string, unknown>>() {
          return { results: [] as T[] };
        },
        async run() {
          if (sql.includes('INSERT INTO customs_os_auth_challenges')) {
            const [challenge_id, user_id, email_normalized, challenge_hash, ip_hash, created_at, expires_at] = this.values;
            challenges.set(String(challenge_id), {
              challenge_id: String(challenge_id),
              user_id: user_id === null ? null : String(user_id),
              email_normalized: String(email_normalized),
              purpose: 'login',
              challenge_hash: String(challenge_hash),
              ip_hash: String(ip_hash),
              created_at: String(created_at),
              expires_at: String(expires_at),
              consumed_at: null,
            });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE customs_os_auth_challenges SET consumed_at')) {
            const [consumed_at, challenge_id, email_normalized, expires_at, ip_hash] = this.values;
            const row = challenges.get(String(challenge_id));
            if (
              row &&
              row.email_normalized === email_normalized &&
              row.purpose === 'login' &&
              row.consumed_at === null &&
              row.expires_at > String(expires_at) &&
              row.ip_hash === ip_hash
            ) {
              row.consumed_at = String(consumed_at);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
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

function challengeRequest(requestEmail = email, protocol = 'https:') {
  return new Request(protocol + '//' + host + '/api/auth/challenge', {
    method: 'POST',
    headers: {
      origin: protocol + '//' + host,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ email: requestEmail }),
  });
}

async function issueChallenge(database: ReturnType<typeof makeDb>, requestEmail = email) {
  const response = await stagingWorker.fetch(challengeRequest(requestEmail), makeEnv(database));
  const body = await response.json() as {
    challenge_id: string;
    challenge: string;
    salt: string;
    iterations: number;
    error?: string;
  };
  return { response, body };
}

async function loginRequest(
  password: string,
  challenge: { challenge_id: string; challenge: string; salt: string; iterations: number },
  requestEmail = email,
) {
  const proof = await createCloudflareLoginProof({ password, ...challenge });
  return new Request('https://' + host + '/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://' + host,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      email: requestEmail,
      challenge_id: challenge.challenge_id,
      proof,
    }),
  });
}

function proofOnlyLoginRequest() {
  return new Request('https://' + host + '/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://' + host,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      email,
      challenge_id: '11111111-1111-4111-8111-111111111111',
      proof: '0'.repeat(64),
    }),
  });
}

function credentialFixture(verifier: string): CredentialFixture {
  return {
    email,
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

describe('D1 administrator challenge login contract', () => {
  it('rejects plaintext HTTP before reading credentials or creating a challenge', async () => {
    const database = makeDb({ credential: null });
    const response = await stagingWorker.fetch(
      challengeRequest(email, 'http:'),
      makeEnv(database),
    );

    expect(response.status).toBe(426);
    expect(await response.json()).toEqual({ error: 'HTTPS_REQUIRED' });
    expect(database.statements).toHaveLength(0);
  });

  it('issues a browser challenge with the 100,000-iteration shared PBKDF2 parameters', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const { response, body } = await issueChallenge(database);

    expect(response.status).toBe(200);
    expect(body.challenge_id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.challenge).toMatch(/^[0-9a-f]{64}$/i);
    expect(body.salt).toMatch(/^[0-9a-f]{32}$/i);
    expect(body.iterations).toBe(100_000);
    expect(database.challenges.get(body.challenge_id)?.user_id).toBe('synthetic-owner-user-id');
    expect(JSON.stringify(body)).not.toContain(verifier);
  });

  it('uses indistinguishable challenge response fields for an unregistered email', async () => {
    const database = makeDb();
    const { response, body } = await issueChallenge(database, 'unknown@example.test');
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['challenge', 'challenge_id', 'iterations', 'salt']);
    expect(body.iterations).toBe(100_000);
    expect(database.challenges.get(body.challenge_id)?.user_id).toBeNull();
  });

  it('accepts a valid browser proof and issues the 12-hour HttpOnly session cookie', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const issued = await issueChallenge(database);
    const request = await loginRequest(syntheticPassword, issued.body);
    const postedBody = await request.clone().json() as Record<string, unknown>;
    const response = await stagingWorker.fetch(request, makeEnv(database));
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect((body.profile as Record<string, unknown>).role).toBe('owner');
    expect(postedBody).toEqual({
      email,
      challenge_id: issued.body.challenge_id,
      proof: expect.stringMatching(/^[0-9a-f]{64}$/i),
    });
    expect(postedBody).not.toHaveProperty('password');
    expect(postedBody).not.toHaveProperty('verifier');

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
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawToken || ''));
    expect(sessionInsert?.values[0]).toBe(hex(new Uint8Array(digest)));
    expect(sessionInsert?.values[0]).not.toBe(rawToken);
    expect(sessionInsert?.values[1]).toBe('synthetic-owner-user-id');
    expect(database.challenges.get(issued.body.challenge_id)?.consumed_at).toBeTruthy();
  });

  it('returns the same credential error for a wrong password and an unknown user', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const wrongPasswordDb = makeDb({ credential: credentialFixture(verifier) });
    const missingUserDb = makeDb();
    const wrongChallenge = await issueChallenge(wrongPasswordDb);
    const missingChallenge = await issueChallenge(missingUserDb, 'unknown-admin@darbandicommercial.ir');

    const wrongPassword = await stagingWorker.fetch(
      await loginRequest('synthetic-wrong-password', wrongChallenge.body),
      makeEnv(wrongPasswordDb),
    );
    const missingUser = await stagingWorker.fetch(
      await loginRequest('synthetic-wrong-password', missingChallenge.body, 'unknown-admin@darbandicommercial.ir'),
      makeEnv(missingUserDb),
    );

    expect(wrongPassword.status).toBe(401);
    expect(missingUser.status).toBe(401);
    expect(await wrongPassword.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(await missingUser.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
  });

  it('checks active IP lockout before reading credentials or challenge rows', async () => {
    const database = makeDb({
      credential: credentialFixture('deliberately-not-read'),
      previousAttempt: {
        window_started_at: new Date().toISOString(),
        attempts: 5,
      },
    });
    const response = await stagingWorker.fetch(proofOnlyLoginRequest(), makeEnv(database));
    const body = await response.json() as Record<string, unknown>;

    expect(response.status).toBe(429);
    expect(body.error).toBe('RATE_LIMITED');
    expect(database.statements.some((item) => item.sql.includes('SELECT c.email, c.user_id, c.verifier, p.id'))).toBe(false);
    expect(database.statements.some((item) => item.sql.includes('FROM customs_os_auth_challenges WHERE challenge_id'))).toBe(false);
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

  it('restores an active D1 session and profile from the HttpOnly cookie', async () => {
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

  it('revokes the current session and clears the single __Host cookie on logout', async () => {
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

  it('rejects legacy plaintext-password POSTs and unrelated public auth endpoints', async () => {
    const database = makeDb();
    const legacyLogin = await stagingWorker.fetch(
      new Request('https://' + host + '/api/auth/login', {
        method: 'POST',
        headers: { origin: 'https://' + host, 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: 'never-send-this' }),
      }),
      makeEnv(database),
    );
    expect(legacyLogin.status).toBe(400);
    expect(await legacyLogin.json()).toEqual({ error: 'INVALID_REQUEST' });

    for (const path of ['/api/auth/proof', '/api/auth/bootstrap']) {
      const response = await stagingWorker.fetch(
        new Request('https://' + host + path),
        makeEnv(makeDb()),
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'AUTH_ROUTE_NOT_FOUND' });
    }
  });
});
