import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { handleAuthApi, AUTH_SESSION_COOKIE_NAME } from './auth-api';
import { hashPassword } from './auth-password';
import { createCloudflareLoginProof } from '../src/lib/cloudflareLoginProof';
import productionWorker from './index';

const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
const syntheticPassword = 'synthetic-only-password-for-auth-api-tests';
const email = 'admin@darbandicommercial.ir';
const sourceIp = '192.0.2.10';

interface CredentialFixture {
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

interface Fixture {
  credential?: CredentialFixture | null;
  previousAttempt?: { window_started_at: string; attempts: number } | null;
  session?: { user_id: string; expires_at: string; session_id: string | null; revoked_at: string | null } | null;
}

function makeDb(fixture: Fixture = {}) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
  const challenges = new Map<string, ChallengeFixture>();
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
            return (fixture.previousAttempt ?? null) as T | null;
          }
          if (sql.includes('SELECT COUNT(*) AS count FROM customs_os_auth_challenges')) {
            const ipHash = String(this.values[0] ?? '');
            const since = String(this.values[1] ?? '');
            const count = [...challenges.values()].filter((row) =>
              row.ip_hash === ipHash && row.created_at > since,
            ).length;
            return { count } as T;
          }
          if (sql.includes('SELECT c.email, c.user_id, c.verifier, p.id')) {
            return (fixture.credential ?? null) as T | null;
          }
          if (sql.includes('FROM customs_os_auth_challenges WHERE challenge_id = ?')) {
            return (challenges.get(String(this.values[0])) ?? null) as T | null;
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

function credentialFixture(verifier: string): CredentialFixture {
  return {
    email,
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

function challengeRequest(requestEmail = email, protocol = 'https:') {
  return new Request(protocol + '//' + host + '/api/auth/challenge', {
    method: 'POST',
    headers: {
      origin: protocol + '//' + host,
      'content-type': 'application/json',
      accept: 'application/json',
      'cf-connecting-ip': sourceIp,
    },
    body: JSON.stringify({ email: requestEmail }),
  });
}

async function issueChallenge(database: ReturnType<typeof makeDb>, requestEmail = email) {
  const response = await handleAuthApi(challengeRequest(requestEmail), database as never);
  const body = await response!.json() as {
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
      'cf-connecting-ip': sourceIp,
    },
    body: JSON.stringify({
      email: requestEmail,
      challenge_id: challenge.challenge_id,
      proof,
    }),
  });
}

function proofOnlyLoginRequest(challengeId: string, requestProof = '0'.repeat(64)) {
  return new Request('https://' + host + '/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://' + host,
      'content-type': 'application/json',
      accept: 'application/json',
      'cf-connecting-ip': sourceIp,
    },
    body: JSON.stringify({ email, challenge_id: challengeId, proof: requestProof }),
  });
}

describe('Cloudflare D1 challenge-based authentication', () => {
  it('rejects plain HTTP before reading D1 or creating a challenge', async () => {
    const database = makeDb();
    const response = await handleAuthApi(challengeRequest(email, 'http:'), database as never);
    expect(response?.status).toBe(426);
    expect(database.statements).toHaveLength(0);
  });

  it('issues a short-lived challenge with the single shared PBKDF2 parameters', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const { response, body } = await issueChallenge(database);

    expect(response?.status).toBe(200);
    expect(body.challenge_id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(body.challenge).toMatch(/^[0-9a-f]{64}$/i);
    expect(body.salt).toMatch(/^[0-9a-f]{32}$/i);
    expect(body.iterations).toBe(100_000);
    expect(Object.keys(body).sort()).toEqual(['challenge', 'challenge_id', 'iterations', 'salt']);
    expect(database.challenges.get(body.challenge_id)?.user_id).toBe('synthetic-owner-id');
    expect(JSON.stringify(body)).not.toContain(verifier);
    expect(database.statements.some((item) => item.sql.includes('INSERT INTO customs_os_auth_challenges'))).toBe(true);
  });

  it('returns the same challenge response shape for an unknown email', async () => {
    const database = makeDb();
    const { response, body } = await issueChallenge(database, 'unknown@example.test');
    expect(response?.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['challenge', 'challenge_id', 'iterations', 'salt']);
    expect(body.iterations).toBe(100_000);
    expect(database.challenges.get(body.challenge_id)?.user_id).toBeNull();
  });

  it('checks IP lockout before reading a credential or challenge row', async () => {
    const database = makeDb({
      previousAttempt: {
        window_started_at: new Date(Date.now() - 30_000).toISOString(),
        attempts: 5,
      },
      credential: credentialFixture('must-not-be-read'),
    });
    const response = await handleAuthApi(proofOnlyLoginRequest('11111111-1111-4111-8111-111111111111'), database as never);
    expect(response?.status).toBe(429);
    expect(database.statements.some((item) => item.sql.includes('customs_os_auth_challenges WHERE challenge_id'))).toBe(false);
    expect(database.statements.some((item) => item.sql.includes('customs_admin_credentials'))).toBe(false);
  });

  it('creates a 12-hour HttpOnly session after validating the browser HMAC proof', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const issued = await issueChallenge(database);
    const request = await loginRequest(syntheticPassword, issued.body);
    const requestBody = await request.clone().json() as Record<string, unknown>;
    const response = await handleAuthApi(request, database as never);
    const body = await response!.json() as Record<string, unknown>;

    expect(response?.status).toBe(200);
    expect(body.authenticated).toBe(true);
    expect(body.profile).toMatchObject({ role: 'owner', organization_id: 'synthetic-organization-id' });
    expect(requestBody).toEqual({
      email,
      challenge_id: issued.body.challenge_id,
      proof: expect.stringMatching(/^[0-9a-f]{64}$/i),
    });
    expect(requestBody).not.toHaveProperty('password');
    expect(requestBody).not.toHaveProperty('verifier');
    expect(JSON.stringify(body)).not.toContain(verifier);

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
    expect(database.challenges.get(issued.body.challenge_id)?.consumed_at).toBeTruthy();
  });

  it('returns one generic credential error for a wrong password and an unknown account', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const wrongPasswordDb = makeDb({ credential: credentialFixture(verifier) });
    const unknownAccountDb = makeDb();
    const wrongChallenge = await issueChallenge(wrongPasswordDb);
    const unknownChallenge = await issueChallenge(unknownAccountDb, 'unknown@example.test');

    const wrong = await handleAuthApi(
      await loginRequest('synthetic-wrong-password', wrongChallenge.body),
      wrongPasswordDb as never,
    );
    const unknown = await handleAuthApi(
      await loginRequest('synthetic-wrong-password', unknownChallenge.body, 'unknown@example.test'),
      unknownAccountDb as never,
    );

    expect(wrong?.status).toBe(401);
    expect(unknown?.status).toBe(401);
    expect(await wrong!.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
    expect(await unknown!.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
  });

  it('rejects a replayed challenge even when its original proof was valid', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const issued = await issueChallenge(database);
    const firstResponse = await handleAuthApi(
      await loginRequest(syntheticPassword, issued.body),
      database as never,
    );
    expect(firstResponse?.status).toBe(200);

    const replay = await handleAuthApi(
      await loginRequest(syntheticPassword, issued.body),
      database as never,
    );
    expect(replay?.status).toBe(401);
    expect(await replay!.json()).toEqual({ error: 'INVALID_CREDENTIALS' });
  });

  it('rejects legacy raw-password login payloads', async () => {
    const database = makeDb();
    const request = new Request('https://' + host + '/api/auth/login', {
      method: 'POST',
      headers: {
        origin: 'https://' + host,
        'content-type': 'application/json',
        'cf-connecting-ip': sourceIp,
      },
      body: JSON.stringify({ email, password: 'never-send-this' }),
    });
    const response = await handleAuthApi(request, database as never);
    expect(response?.status).toBe(400);
    expect(await response!.json()).toEqual({ error: 'INVALID_REQUEST' });
  });

  it('restores and revokes a session using the canonical HttpOnly cookie', async () => {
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

  it('keeps the browser authentication path on same-origin challenge/login/session/logout endpoints', () => {
    const files = [
      new URL('../src/pages/LoginPage.tsx', import.meta.url),
      new URL('../src/context/AuthContext.tsx', import.meta.url),
      new URL('../src/components/SessionLifecycle.tsx', import.meta.url),
    ];
    const sources = files.map((file) => readFileSync(file, 'utf8'));
    for (const source of sources) {
      expect(source).not.toMatch(/from\s+['"](?:\.\.\/lib\/supabase|@supabase\/supabase-js)['"]/);
    }
    expect(sources[0]).toContain("fetch('/api/auth/challenge'");
    expect(sources[0]).toContain("fetch('/api/auth/login'");
    expect(sources[0]).not.toContain('JSON.stringify({ email: email.trim().toLowerCase(), password })');
    expect(sources[1]).toContain("fetch('/api/auth/session'");
    expect(sources[1]).toContain("fetch('/api/auth/logout'");
    expect(sources[2]).toContain("fetch('/api/auth/session'");
  });

  it('routes challenge requests through the main Worker auth handler', async () => {
    const verifier = await hashPassword(syntheticPassword);
    const database = makeDb({ credential: credentialFixture(verifier) });
    const response = await productionWorker.fetch(
      challengeRequest(),
      { CUSTOMS_AUTH_DB: database } as never,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('challenge_id');
  });

  it('does not expose unrelated proof or public bootstrap endpoints', async () => {
    for (const path of ['/api/auth/proof', '/api/auth/bootstrap']) {
      const response = await productionWorker.fetch(
        new Request('https://' + host + path),
        { CUSTOMS_AUTH_DB: makeDb() } as never,
      );
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'AUTH_ROUTE_NOT_FOUND' });
    }
  });
});
