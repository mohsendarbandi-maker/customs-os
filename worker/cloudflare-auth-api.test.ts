import { describe, expect, it } from 'vitest';
import {
  createCloudflareAuthProof,
  deriveCloudflarePasswordVerifier,
  type CloudflareAuthChallenge,
} from '../src/lib/cloudflareAuthCrypto';
import {
  encryptCloudflareVerifierForStorage,
  handleCloudflareAuthApi,
  resolveCloudflareAuthSession,
  type CloudflareAuthDatabase,
  type CloudflareAuthStatement,
} from './cloudflare-auth-api';

const TEST_PEPPER = 'ab'.repeat(32);
const TEST_IP = '192.0.2.10';

type TestCredential = {
  user_id: string;
  email_normalized: string;
  password_verifier_encrypted: string;
  password_verifier_iv: string;
  password_salt: string;
  password_iterations: number;
  failed_attempts: number;
  locked_until: string | null;
  password_reset_required: number;
};
type TestPrincipal = {
  user_id: string;
  organization_id: string;
  role: string;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  is_active: number;
  verified_at: string | null;
};
type TestSession = {
  session_id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  device_label: string;
  app_origin: string;
};
type TestChallenge = {
  challenge_id: string;
  user_id: string | null;
  email_normalized: string;
  purpose: 'login' | 'password_change';
  challenge_hash: string;
  ip_hash: string;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
};
type TestSourceProfile = {
  id: string;
  organization_id: string;
  email: string | null;
  full_name: string;
  role: 'owner' | 'admin';
  is_active: number;
};

class MemoryAuthD1 implements CloudflareAuthDatabase {
  credential: TestCredential | null = null;
  principal: TestPrincipal | null = null;
  profiles: TestSourceProfile[] = [];
  sessions: TestSession[] = [];
  challenges: TestChallenge[] = [];
  attempts = new Map<string, { window_started_at: string; attempts: number }>();
  audit: Array<{ event_type: string; target_user_id: string }> = [];

  prepare(sql: string): CloudflareAuthStatement {
    let values: unknown[] = [];
    const statement: CloudflareAuthStatement = {
      bind: (...input: unknown[]) => { values = input; return statement; },
      first: async <T>() => {
        if (sql.includes('FROM customs_os_auth_login_attempts')) {
          return (this.attempts.get(String(values[0])) ?? null) as T | null;
        }
        if (sql.includes('FROM customs_os_auth_credentials WHERE email_normalized')) {
          const email = String(values[0]);
          if (!this.credential || this.credential.email_normalized !== email) return null;
          if (sql.includes('password_verifier_encrypted')) return this.credential as T;
          return {
            user_id: this.credential.user_id,
            email_normalized: this.credential.email_normalized,
            password_salt: this.credential.password_salt,
            password_iterations: this.credential.password_iterations,
          } as T;
        }
        if (sql.includes('FROM customs_os_auth_credentials WHERE user_id')) {
          if (!this.credential || this.credential.user_id !== values[0]) return null;
          return this.credential as T;
        }
        if (sql.includes('FROM customs_os_auth_principals WHERE user_id')) {
          return (this.principal?.user_id === values[0]
            ? { ...this.principal, id: this.principal.user_id }
            : null) as T | null;
        }
        if (sql.includes('FROM customs_os_auth_sessions s')) {
          const [tokenHash, nowIso] = values as string[];
          const session = this.sessions.find(item =>
            item.token_hash === tokenHash && item.revoked_at === null && item.expires_at > nowIso
          );
          if (!session || !this.credential || !this.principal) return null;
          return {
            session_id: session.session_id,
            user_id: session.user_id,
            token_hash: session.token_hash,
            expires_at: session.expires_at,
            last_seen_at: session.last_seen_at,
            email_normalized: this.credential.email_normalized,
            id: this.principal.user_id,
            organization_id: this.principal.organization_id,
            role: this.principal.role,
            client_id: this.principal.client_id,
            full_name: this.principal.full_name,
            phone: this.principal.phone,
            is_active: this.principal.is_active,
            verified_at: this.principal.verified_at,
          } as T;
        }
        if (sql.includes('SELECT password_reset_required FROM customs_os_auth_credentials')) {
          return this.credential as T | null;
        }
        throw new Error('Unexpected auth D1 first query: ' + sql);
      },
      all: async <T>() => {
        if (sql.includes('FROM profiles') && sql.includes('organization_id = ?')) {
          const [organizationId] = values as string[];
          return {
            results: this.profiles.filter(item =>
              item.organization_id === organizationId && item.is_active === 1
            ).slice(0, 2) as T[],
          };
        }
        if (sql.includes('FROM customs_os_auth_sessions WHERE user_id')) {
          const [currentHash, userId, now] = values as string[];
          const results = this.sessions
            .filter(item => item.user_id === userId && !item.revoked_at && item.expires_at > now)
            .map(item => ({
              session_id: item.session_id,
              device_label: item.device_label,
              app_origin: item.app_origin,
              created_at: item.created_at,
              last_seen_at: item.last_seen_at,
              is_current: item.token_hash === currentHash ? 1 : 0,
            }));
          return { results: results as T[] };
        }
        throw new Error('Unexpected auth D1 all query: ' + sql);
      },
      run: async () => {
        if (sql.startsWith('DELETE FROM customs_os_auth_challenges')) {
          this.challenges = this.challenges.filter(item =>
            item.expires_at > String(values[0]) && item.consumed_at === null
          );
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_challenges')) {
          const [challenge_id, user_id, email_normalized, purpose, challenge_hash, ip_hash, created_at, expires_at] = values as [
            string, string | null, string, 'login' | 'password_change', string, string, string, string
          ];
          this.challenges.push({
            challenge_id, user_id, email_normalized, purpose, challenge_hash, ip_hash,
            created_at, expires_at, consumed_at: null,
          });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_challenges SET consumed_at')) {
          const [consumedAt, challengeId, email, purpose, challengeHash, ipHash, now, userId] = values as [
            string, string, string, string, string, string, string, string | null
          ];
          const challenge = this.challenges.find(item =>
            item.challenge_id === challengeId &&
            item.email_normalized === email &&
            item.purpose === purpose &&
            item.challenge_hash === challengeHash &&
            item.ip_hash === ipHash &&
            item.consumed_at === null &&
            item.expires_at > now &&
            (userId === null || item.user_id === userId)
          );
          if (challenge) challenge.consumed_at = consumedAt;
          return { meta: { changes: challenge ? 1 : 0 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_credentials SET password_verifier_encrypted')) {
          const [encrypted, iv, salt, iterations, changedAt, updatedAt, userId] = values as [
            string, string, string, number, string, string, string
          ];
          if (!this.credential || this.credential.user_id !== userId) return { meta: { changes: 0 } };
          this.credential.password_verifier_encrypted = encrypted;
          this.credential.password_verifier_iv = iv;
          this.credential.password_salt = salt;
          this.credential.password_iterations = iterations;
          this.credential.failed_attempts = 0;
          this.credential.locked_until = null;
          this.credential.password_reset_required = 0;
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_credentials SET failed_attempts = ?')) {
          if (this.credential) {
            this.credential.failed_attempts = Number(values[0]);
            this.credential.locked_until = values[1] as string | null;
          }
          return { meta: { changes: this.credential ? 1 : 0 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_credentials SET failed_attempts = 0')) {
          if (this.credential) {
            this.credential.failed_attempts = 0;
            this.credential.locked_until = null;
          }
          return { meta: { changes: this.credential ? 1 : 0 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_sessions')) {
          const [session_id, user_id, token_hash, created_at, expires_at, last_seen_at, device_label, app_origin] = values as string[];
          this.sessions.push({
            session_id, user_id, token_hash, created_at, expires_at, last_seen_at,
            revoked_at: null, device_label, app_origin,
          });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('DELETE FROM customs_os_auth_login_attempts')) {
          this.attempts.delete(String(values[0]));
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_login_attempts')) {
          const [ipHash, windowStartedAt] = values as string[];
          this.attempts.set(ipHash, { window_started_at: windowStartedAt, attempts: 1 });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_login_attempts')) {
          const ipHash = String(values[0]);
          const previous = this.attempts.get(ipHash);
          if (previous) previous.attempts = Math.min(previous.attempts + 1, 100);
          return { meta: { changes: previous ? 1 : 0 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_credentials')) {
          const [user_id, email_normalized, password_verifier_encrypted, password_verifier_iv, password_salt, password_iterations, password_reset_required] = values as [
            string, string, string, string, string, number, number, string, string, string
          ];
          this.credential = {
            user_id,
            email_normalized,
            password_verifier_encrypted,
            password_verifier_iv,
            password_salt,
            password_iterations,
            failed_attempts: 0,
            locked_until: null,
            password_reset_required,
          };
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_principals')) {
          const [user_id, organization_id, role, full_name, verified_at] = values as [string, string, string, string, string, string, string];
          this.principal = {
            user_id,
            organization_id,
            role,
            client_id: null,
            full_name,
            phone: null,
            is_active: 1,
            verified_at,
          };
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('INSERT INTO customs_os_auth_audit_events')) {
          this.audit.push({ event_type: String(values[3]), target_user_id: String(values[2]) });
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_sessions SET last_seen_at')) {
          const [lastSeen, tokenHash] = values as string[];
          const session = this.sessions.find(item => item.token_hash === tokenHash);
          if (session) session.last_seen_at = lastSeen;
          return { meta: { changes: session ? 1 : 0 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_sessions SET revoked_at') && sql.includes('token_hash <> ?')) {
          const [revokedAt, userId, currentTokenHash] = values as string[];
          const targets = this.sessions.filter(item =>
            item.user_id === userId && item.revoked_at === null && item.token_hash !== currentTokenHash
          );
          targets.forEach(item => { item.revoked_at = revokedAt; });
          return { meta: { changes: targets.length } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_sessions SET token_hash =')) {
          const [tokenHash, createdAt, expiresAt, lastSeenAt, deviceLabel, previousHash] = values as string[];
          const session = this.sessions.find(item =>
            item.token_hash === previousHash && item.revoked_at === null
          );
          if (!session) return { meta: { changes: 0 } };
          session.token_hash = tokenHash;
          session.created_at = createdAt;
          session.expires_at = expiresAt;
          session.last_seen_at = lastSeenAt;
          session.device_label = deviceLabel;
          return { meta: { changes: 1 } };
        }
        if (sql.startsWith('UPDATE customs_os_auth_sessions SET revoked_at')) {
          const [revokedAt, tokenHash] = values as string[];
          const session = this.sessions.find(item => item.token_hash === tokenHash);
          if (session) session.revoked_at = revokedAt;
          return { meta: { changes: session ? 1 : 0 } };
        }
        throw new Error('Unexpected auth D1 run query: ' + sql);
      },
    };
    return statement;
  }

  async batch(statements: CloudflareAuthStatement[]) {
    const results: Array<{ meta: { changes: number } }> = [];
    for (const statement of statements) {
      const result = await statement.run();
      results.push({ meta: { changes: Number(result.meta?.changes || 0) } });
    }
    return results;
  }
}

const makeAdminDatabase = (
  profileId = 'legacy-owner-profile-id',
  email: string | null = 'admin@darbandicommercial.ir',
) => {
  const db = new MemoryAuthD1();
  db.profiles.push({
    id: profileId,
    organization_id: 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd',
    email,
    full_name: 'مدیر سامانه',
    role: 'owner',
    is_active: 1,
  });
  return db;
};

const makeReadyDatabase = async () => {
  const db = new MemoryAuthD1();
  const verifier = await deriveCloudflarePasswordVerifier('Strong-Password-2026!');
  const encrypted = await encryptCloudflareVerifierForStorage(
    TEST_PEPPER, 'owner-1', 'owner@example.com', verifier.verifier,
  );
  db.credential = {
    user_id: 'owner-1',
    email_normalized: 'owner@example.com',
    ...encrypted,
    password_salt: verifier.salt,
    password_iterations: verifier.iterations,
    failed_attempts: 0,
    locked_until: null,
    password_reset_required: 0,
  };
  db.principal = {
    user_id: 'owner-1',
    organization_id: 'org-1',
    role: 'owner',
    client_id: null,
    full_name: 'مدیر سامانه',
    phone: null,
    is_active: 1,
    verified_at: '2026-11-26T00:00:00.000Z',
  };
  return db;
};

const makeChallenge = async (
  db: CloudflareAuthDatabase,
  email = 'OWNER@example.com',
  bootstrapPassword?: string,
) => {
  const request = new Request('https://darbandicommercial.ir/api/auth/challenge', {
    method: 'POST',
    headers: {
      origin: 'https://darbandicommercial.ir',
      'content-type': 'application/json',
      'cf-connecting-ip': TEST_IP,
    },
    body: JSON.stringify({ email }),
  });
  const response = await handleCloudflareAuthApi(
    request,
    db,
    new URL(request.url),
    { AUTH_PEPPER: TEST_PEPPER, AUTH_BOOTSTRAP_PASSWORD: bootstrapPassword },
  );
  if (!response.ok) throw new Error('Could not create login challenge: ' + response.status);
  return await response.json() as CloudflareAuthChallenge;
};

const completeLogin = async (
  db: CloudflareAuthDatabase,
  challenge: CloudflareAuthChallenge,
  email = 'OWNER@example.com',
  password = 'Strong-Password-2026!',
) => {
  const proof = await createCloudflareAuthProof(email, 'login', challenge, password, 1);
  const request = new Request('https://darbandicommercial.ir/api/auth/login', {
    method: 'POST',
    headers: {
      origin: 'https://darbandicommercial.ir',
      'content-type': 'application/json',
      'cf-connecting-ip': TEST_IP,
      'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    },
    body: JSON.stringify({
      email,
      challenge_id: challenge.challenge_id,
      challenge: challenge.challenge,
      proof,
    }),
  });
  return handleCloudflareAuthApi(
    request, db, new URL(request.url), { AUTH_PEPPER: TEST_PEPPER },
  );
};

describe('Cloudflare browser-side auth cryptography', () => {
  it('derives fixed-cost PBKDF2 verifiers without sending a plaintext password to the Worker', async () => {
    const verifier = await deriveCloudflarePasswordVerifier('Strong-Password-2026!');
    expect(verifier.verifier).toMatch(/^[0-9a-f]{64}$/);
    expect(verifier.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(verifier.iterations).toBe(600_000);
  });

  it('generates a one-time HMAC proof bound to the email, purpose, and UUID challenge', async () => {
    const challenge: CloudflareAuthChallenge = {
      challenge_id: '550e8400-e29b-41d4-a716-446655440000',
      challenge: 'a'.repeat(64),
      salt: 'b'.repeat(64),
      iterations: 600_000,
      expires_in: 120,
    };
    const proof = await createCloudflareAuthProof(' Owner@Example.com ', 'login', challenge, 'Strong-Password-2026!');
    expect(proof).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects unsupported work factors and weak passwords in the browser helper', async () => {
    await expect(deriveCloudflarePasswordVerifier('short')).rejects.toThrow('PASSWORD_POLICY');
    await expect(deriveCloudflarePasswordVerifier('Strong-Password-2026!', 'b'.repeat(64), 100_000))
      .rejects.toThrow('UNSUPPORTED_PASSWORD_KDF');
  });
});

describe('Cloudflare D1 authentication HTTP boundary', () => {
  it('rejects cross-origin login before accessing the database', async () => {
    const request = new Request('https://darbandicommercial.ir/api/auth/challenge', {
      method: 'POST',
      headers: {
        origin: 'https://attacker.example',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const response = await handleCloudflareAuthApi(
      request,
      { prepare() { throw new Error('database should not be touched'); }, async batch() { throw new Error('database should not be touched'); } },
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, error: 'ORIGIN_FORBIDDEN' });
  });

  it('keeps unknown-account challenge salts stable without exposing account existence', async () => {
    const db = new MemoryAuthD1();
    const first = await makeChallenge(db);
    const second = await makeChallenge(db);
    expect(first.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(second.salt).toBe(first.salt);
    expect(first.iterations).toBe(600_000);
    expect(db.challenges).toHaveLength(2);
  });

  it('enrolls and logs in the one existing administrator profile without creating another profile', async () => {
    const db = makeAdminDatabase();
    const email = 'admin@darbandicommercial.ir';
    const password = 'legacy88';
    const challenge = await makeChallenge(db, email, password);
    expect(challenge.bootstrap_required).toBe(true);

    const verifier = await deriveCloudflarePasswordVerifier(password, undefined, undefined, 1);
    const bootstrapRequest = new Request('https://darbandicommercial.ir/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        'content-type': 'application/json',
        'cf-connecting-ip': TEST_IP,
      },
      body: JSON.stringify({
        email,
        password,
        new_verifier: verifier.verifier,
        new_salt: verifier.salt,
        new_iterations: verifier.iterations,
      }),
    });
    const bootstrapResponse = await handleCloudflareAuthApi(
      bootstrapRequest,
      db,
      new URL(bootstrapRequest.url),
      { AUTH_PEPPER: TEST_PEPPER, AUTH_BOOTSTRAP_PASSWORD: password },
    );
    expect(bootstrapResponse.status).toBe(201);
    expect(await bootstrapResponse.json()).toMatchObject({ ok: true, enrolled: true });
    expect(db.profiles).toHaveLength(1);
    expect(db.credential?.user_id).toBe(db.profiles[0].id);
    expect(db.principal?.user_id).toBe(db.profiles[0].id);
    expect(db.principal?.organization_id).toBe(db.profiles[0].organization_id);
    expect(db.audit.map(item => item.event_type)).toContain('credential_enrolled');

    const loginChallenge = await makeChallenge(db, email, password);
    expect(loginChallenge.bootstrap_required).not.toBe(true);
    const loginResponse = await completeLogin(db, loginChallenge, email, password);
    expect(loginResponse.status).toBe(200);
    const body = await loginResponse.json() as {
      authenticated: boolean;
      user: { id: string };
      profile: { organization_id: string; role: string };
      password_reset_required: boolean;
    };
    expect(body.authenticated).toBe(true);
    expect(body.password_reset_required).toBe(true);
    expect(db.credential?.password_reset_required).toBe(1);
    expect(body.user.id).toBe(db.profiles[0].id);
    expect(body.profile).toMatchObject({
      organization_id: db.profiles[0].organization_id,
      role: 'owner',
    });
    expect(db.profiles).toHaveLength(1);
    expect(db.sessions).toHaveLength(1);

    const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0] || '';
    const operationalSession = await resolveCloudflareAuthSession(
      new Request('https://darbandicommercial.ir/api/cases', { headers: { cookie } }),
      db,
    );
    expect(operationalSession).toBeNull();
  });

  it('allows full operations access immediately when the initial admin passphrase meets the password policy', async () => {
    const db = makeAdminDatabase();
    const email = 'admin@darbandicommercial.ir';
    const password = 'Strong-Admin-Passphrase-2026!';
    const challenge = await makeChallenge(db, email, password);
    const verifier = await deriveCloudflarePasswordVerifier(password, undefined, undefined, 1);
    const request = new Request('https://darbandicommercial.ir/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        'content-type': 'application/json',
        'cf-connecting-ip': TEST_IP,
      },
      body: JSON.stringify({
        email,
        password,
        new_verifier: verifier.verifier,
        new_salt: verifier.salt,
        new_iterations: verifier.iterations,
      }),
    });
    const enrolled = await handleCloudflareAuthApi(
      request,
      db,
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER, AUTH_BOOTSTRAP_PASSWORD: password },
    );
    expect(enrolled.status).toBe(201);
    expect(db.profiles).toHaveLength(1);
    expect(db.credential?.password_reset_required).toBe(0);

    const loginChallenge = await makeChallenge(db, email);
    const login = await completeLogin(db, loginChallenge, email, password);
    expect(login.status).toBe(200);
    expect(await login.json()).toMatchObject({ password_reset_required: false });
    const cookie = login.headers.get('set-cookie')?.split(';')[0] || '';
    await expect(resolveCloudflareAuthSession(
      new Request('https://darbandicommercial.ir/api/cases', { headers: { cookie } }),
      db,
    )).resolves.toMatchObject({ userId: db.profiles[0].id });
  });

  it('allows one uniquely eligible legacy profile with a missing email field but does not create another profile', async () => {
    const db = makeAdminDatabase('legacy-admin-without-email', null);
    const email = 'admin@darbandicommercial.ir';
    const password = 'legacy88';
    const challenge = await makeChallenge(db, email, password);
    const verifier = await deriveCloudflarePasswordVerifier(password, undefined, undefined, 1);
    const request = new Request('https://darbandicommercial.ir/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        'content-type': 'application/json',
        'cf-connecting-ip': TEST_IP,
      },
      body: JSON.stringify({
        email,
        password,
        new_verifier: verifier.verifier,
        new_salt: verifier.salt,
        new_iterations: verifier.iterations,
      }),
    });
    const response = await handleCloudflareAuthApi(
      request,
      db,
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER, AUTH_BOOTSTRAP_PASSWORD: password },
    );
    expect(response.status).toBe(201);
    expect(db.profiles).toHaveLength(1);
    expect(db.credential?.user_id).toBe('legacy-admin-without-email');
    expect(db.principal?.user_id).toBe('legacy-admin-without-email');
  });

  it('refuses admin enrollment when no matching existing active profile exists', async () => {
    const db = new MemoryAuthD1();
    const email = 'admin@darbandicommercial.ir';
    const password = 'Strong-Password-2026!';
    const challenge = await makeChallenge(db, email, password);
    const verifier = await deriveCloudflarePasswordVerifier(password);
    const request = new Request('https://darbandicommercial.ir/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        'content-type': 'application/json',
        'cf-connecting-ip': TEST_IP,
      },
      body: JSON.stringify({
        email,
        password,
        new_verifier: verifier.verifier,
        new_salt: verifier.salt,
        new_iterations: verifier.iterations,
      }),
    });
    const response = await handleCloudflareAuthApi(
      request,
      db,
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER, AUTH_BOOTSTRAP_PASSWORD: password },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'ADMIN_PROFILE_NOT_ELIGIBLE' });
    expect(db.credential).toBeNull();
    expect(db.principal).toBeNull();
    expect(db.profiles).toHaveLength(0);
  });

  it('creates a tenant-scoped session for a verified active account and restores it from a subdomain', async () => {
    const db = await makeReadyDatabase();
    const challenge = await makeChallenge(db);
    const loginResponse = await completeLogin(db, challenge);
    expect(loginResponse.status).toBe(200);
    const loginBody = await loginResponse.json() as {
      authenticated: boolean;
      profile: { organization_id: string; role: string };
      session_id: string;
    };
    expect(loginBody.authenticated).toBe(true);
    expect(loginBody.profile).toMatchObject({ organization_id: 'org-1', role: 'owner' });
    expect(db.sessions).toHaveLength(1);
    expect(db.audit.map(item => item.event_type)).toContain('login');

    const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookie).toMatch(/^customs_os_session=[0-9a-f]{64}$/);
    const setCookie = loginResponse.headers.get('set-cookie') || '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Domain=.darbandicommercial.ir');

    // The same protected session must restore on every first-party app hostname.
    for (const hostname of [
      'darbandicommercial.ir',
      'mobile.darbandicommercial.ir',
      'chat.darbandicommercial.ir',
      'reminders.darbandicommercial.ir',
    ]) {
      const sessionRequest = new Request(`https://${hostname}/api/auth/session`, {
        headers: { cookie },
      });
      const sessionResponse = await handleCloudflareAuthApi(
        sessionRequest,
        db,
        new URL(sessionRequest.url),
        { AUTH_PEPPER: TEST_PEPPER },
      );
      expect(sessionResponse.status).toBe(200);
      expect(await sessionResponse.json()).toMatchObject({
        authenticated: true,
        user: { id: 'owner-1', email: 'owner@example.com' },
        profile: { organization_id: 'org-1', role: 'owner' },
      });
    }

    const replay = await completeLogin(db, challenge);
    expect(replay.status).toBe(401);
  });

  it('changes the password with a one-time proof, rotates the current session, and revokes other devices', async () => {
    const db = await makeReadyDatabase();
    const email = 'owner@example.com';
    const oldPassword = 'Strong-Password-2026!';
    const newPassword = 'Even-Stronger-Password-2026!';

    db.credential!.password_reset_required = 1;
    const firstLoginChallenge = await makeChallenge(db, email);
    const firstLogin = await completeLogin(db, firstLoginChallenge, email, oldPassword);
    expect(firstLogin.status).toBe(200);
    const oldCookie = firstLogin.headers.get('set-cookie')?.split(';')[0] || '';
    expect(oldCookie).toMatch(/^customs_os_session=[0-9a-f]{64}$/);
    await expect(resolveCloudflareAuthSession(
      new Request('https://darbandicommercial.ir/api/cases', { headers: { cookie: oldCookie } }),
      db,
    )).resolves.toBeNull();

    const otherLoginChallenge = await makeChallenge(db, email);
    const otherLogin = await completeLogin(db, otherLoginChallenge, email, oldPassword);
    expect(otherLogin.status).toBe(200);
    const otherCookie = otherLogin.headers.get('set-cookie')?.split(';')[0] || '';
    expect(db.sessions).toHaveLength(2);

    const passwordChallengeRequest = new Request('https://darbandicommercial.ir/api/auth/password/challenge', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        cookie: oldCookie,
        'cf-connecting-ip': TEST_IP,
      },
    });
    const passwordChallengeResponse = await handleCloudflareAuthApi(
      passwordChallengeRequest,
      db,
      new URL(passwordChallengeRequest.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(passwordChallengeResponse.status).toBe(200);
    const passwordChallenge = await passwordChallengeResponse.json() as CloudflareAuthChallenge;

    const proof = await createCloudflareAuthProof(
      email, 'password_change', passwordChallenge, oldPassword, 1,
    );
    const replacement = await deriveCloudflarePasswordVerifier(newPassword);
    const changeRequest = new Request('https://darbandicommercial.ir/api/auth/password/change', {
      method: 'POST',
      headers: {
        origin: 'https://darbandicommercial.ir',
        cookie: oldCookie,
        'content-type': 'application/json',
        'cf-connecting-ip': TEST_IP,
        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      },
      body: JSON.stringify({
        challenge_id: passwordChallenge.challenge_id,
        challenge: passwordChallenge.challenge,
        proof,
        new_verifier: replacement.verifier,
        new_salt: replacement.salt,
        new_iterations: replacement.iterations,
      }),
    });
    const changeResponse = await handleCloudflareAuthApi(
      changeRequest,
      db,
      new URL(changeRequest.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(changeResponse.status).toBe(200);
    expect(await changeResponse.json()).toMatchObject({
      ok: true,
      password_reset_required: false,
    });
    expect(db.credential?.password_salt).toBe(replacement.salt);
    expect(db.audit.map(item => item.event_type)).toContain('password_changed');
    expect(db.credential?.password_reset_required).toBe(0);

    const rotatedCookie = changeResponse.headers.get('set-cookie')?.split(';')[0] || '';
    expect(rotatedCookie).toMatch(/^customs_os_session=[0-9a-f]{64}$/);
    expect(rotatedCookie).not.toBe(oldCookie);
    await expect(resolveCloudflareAuthSession(
      new Request('https://darbandicommercial.ir/api/cases', { headers: { cookie: rotatedCookie } }),
      db,
    )).resolves.toMatchObject({ userId: 'owner-1' });
    const [oldSession, rotatedSession, otherSession] = await Promise.all([
      handleCloudflareAuthApi(
        new Request('https://darbandicommercial.ir/api/auth/session', { headers: { cookie: oldCookie } }),
        db,
        new URL('https://darbandicommercial.ir/api/auth/session'),
        { AUTH_PEPPER: TEST_PEPPER },
      ),
      handleCloudflareAuthApi(
        new Request('https://darbandicommercial.ir/api/auth/session', { headers: { cookie: rotatedCookie } }),
        db,
        new URL('https://darbandicommercial.ir/api/auth/session'),
        { AUTH_PEPPER: TEST_PEPPER },
      ),
      handleCloudflareAuthApi(
        new Request('https://darbandicommercial.ir/api/auth/session', { headers: { cookie: otherCookie } }),
        db,
        new URL('https://darbandicommercial.ir/api/auth/session'),
        { AUTH_PEPPER: TEST_PEPPER },
      ),
    ]);
    expect(await oldSession.json()).toMatchObject({ authenticated: false });
    expect(await rotatedSession.json()).toMatchObject({ authenticated: true });
    expect(await otherSession.json()).toMatchObject({ authenticated: false });

    const oldPasswordChallenge = await makeChallenge(db, email);
    const oldPasswordLogin = await completeLogin(db, oldPasswordChallenge, email, oldPassword);
    expect(oldPasswordLogin.status).toBe(401);

    const newPasswordChallenge = await makeChallenge(db, email);
    const newPasswordLogin = await completeLogin(db, newPasswordChallenge, email, newPassword);
    expect(newPasswordLogin.status).toBe(200);
  });

  it('does not create a session for a disabled profile', async () => {
    const db = await makeReadyDatabase();
    db.principal!.is_active = 0;
    const challenge = await makeChallenge(db);
    const response = await completeLogin(db, challenge);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: 'ACCOUNT_NOT_READY_OR_DISABLED' });
    expect(db.sessions).toHaveLength(0);
  });

  it('does not expose internal D1 errors to the caller', async () => {
    const brokenDatabase: CloudflareAuthDatabase = {
      prepare() { throw new Error('private sql internals'); },
      async batch() { throw new Error('private sql internals'); },
    };
    const request = new Request('https://darbandicommercial.ir/api/auth/challenge', {
      method: 'POST',
      headers: { origin: 'https://darbandicommercial.ir', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const response = await handleCloudflareAuthApi(
      request,
      brokenDatabase,
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain('AUTH_STORAGE_UNAVAILABLE');
    expect(body).not.toContain('private sql internals');
  });

  it('fails closed when the Worker-side encryption secret is missing', async () => {
    const request = new Request('https://darbandicommercial.ir/api/auth/challenge', {
      method: 'POST',
      headers: { origin: 'https://darbandicommercial.ir', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com' }),
    });
    const response = await handleCloudflareAuthApi(
      request,
      { prepare() { throw new Error('must not access D1'); }, async batch() { throw new Error('must not access D1'); } },
      new URL(request.url),
      {},
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'AUTH_NOT_CONFIGURED' });
  });

  it('returns an unauthenticated session without querying D1 when no cookie exists', async () => {
    const request = new Request('https://darbandicommercial.ir/api/auth/session');
    const response = await handleCloudflareAuthApi(
      request,
      { prepare() { throw new Error('database should not be touched'); }, async batch() { throw new Error('database should not be touched'); } },
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: false });
  });

  it('returns a 404 for unsupported auth routes', async () => {
    const request = new Request('https://darbandicommercial.ir/api/auth/unexpected');
    const response = await handleCloudflareAuthApi(
      request,
      { prepare() { throw new Error('database should not be touched'); }, async batch() { throw new Error('database should not be touched'); } },
      new URL(request.url),
      { AUTH_PEPPER: TEST_PEPPER },
    );
    expect(response.status).toBe(404);
  });
});
