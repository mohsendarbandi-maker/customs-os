import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { handleAuthApi, type AuthD1Database } from '../worker/auth-api';
import { hashPassword } from '../worker/auth-password';

type Row = Record<string, unknown>;

class MigratedOwnerD1 {
  readonly legacyCredential: { user_id: string; email: string; verifier: string };
  readonly migratedCredential: { user_id: string; email: string; verifier: string };
  challenge: Row | null = null;
  session: Row | null = null;

  constructor(legacyCredential: { user_id: string; email: string; verifier: string }) {
    this.legacyCredential = legacyCredential;
    // Model the INSERT ... SELECT in migration 0024: the legacy row is copied,
    // unchanged, to the new per-user credential table.
    this.migratedCredential = { ...legacyCredential };
  }

  prepare(sql: string) {
    const values: unknown[] = [];
    const normalized = sql.replace(/\s+/g, ' ').trim();

    const statement = {
      bind(...args: unknown[]) { values.splice(0, values.length, ...args); return statement; },
      first: async <T = Row>(): Promise<T | null> => {
        if (normalized.includes('SELECT window_started_at, attempts FROM customs_os_auth_login_attempts')) return null;
        if (/FROM customs_admin_user_credentials c (?:LEFT )?JOIN profiles p/.test(normalized)) {
          const c = this.migratedCredential;
          return {
            email: c.email, user_id: c.user_id, verifier: c.verifier,
            id: c.user_id, organization_id: 'org-owner', role: 'owner',
            client_id: null, full_name: 'Owner', phone: null, is_active: 1,
          } as T;
        }
        if (normalized.includes('SELECT COUNT(*) AS count FROM customs_os_auth_challenges')) return { count: 0 } as T;
        if (normalized.includes('FROM customs_os_auth_challenges WHERE challenge_id')) return this.challenge as T | null;
        if (normalized.includes('RETURNING attempts, window_started_at')) {
          return { attempts: 1, window_started_at: values[1] } as T;
        }
        if (normalized.includes('FROM customs_admin_sessions WHERE token_hash')) {
          const hash = values[0];
          return this.session && this.session.token_hash === hash
            ? { user_id: this.session.user_id, expires_at: this.session.expires_at,
                session_id: this.session.session_id, revoked_at: null } as T
            : null;
        }
        return null;
      },
      async all<T = Row>(): Promise<{ results: T[] }> { return { results: [] }; },
      run: async (): Promise<{ meta?: { changes?: number } }> => {
        if (normalized.startsWith('INSERT INTO customs_admin_sessions')) {
          this.session = {
            token_hash: values[0], user_id: values[1], expires_at: values[2],
            session_id: values[3], revoked_at: null,
          };
          return { meta: { changes: 1 } };
        }
        if (normalized.startsWith('INSERT INTO customs_os_auth_challenges')) {
          this.challenge = {
            challenge_id: values[0], user_id: values[1], email_normalized: values[2],
            challenge_hash: values[3], ip_hash: values[4], created_at: values[5],
            expires_at: values[6], consumed_at: null, purpose: 'login',
          };
          return { meta: { changes: 1 } };
        }
        if (normalized.startsWith('UPDATE customs_os_auth_challenges SET consumed_at')) {
          if (!this.challenge || this.challenge.challenge_id !== values[1] || this.challenge.consumed_at) {
            return { meta: { changes: 0 } };
          }
          this.challenge.consumed_at = values[0];
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    };
    return statement;
  }

  async batch(statements: Array<{ run(): Promise<{ meta?: { changes?: number } }> }>) {
    // Capture the session row created by the real login handler. The mock's
    // statement wrapper exposes bound values through the SQL-aware helper below.
    for (const statement of statements) await statement.run();
    return [];
  }
}

function hexToBytes(value: string): Uint8Array {
  return new Uint8Array(value.match(/.{2}/g)!.map((part) => Number.parseInt(part, 16)));
}

describe('owner login after migration 0024', () => {
  it('authenticates using the owner verifier copied from the legacy credential table', async () => {
    const root = path.resolve(__dirname, '..');
    const migration = fs.readFileSync(path.join(root, 'migrations/cloudflare-d1/0024_broker_enrollment.sql'), 'utf8');
    const password = 'Owner-existing-password-for-test';
    const verifier = await hashPassword(password);
    const db = new MigratedOwnerD1({
      user_id: 'owner-user-id',
      email: 'owner@example.test',
      verifier,
    });

    expect(migration).toMatch(
      /INSERT OR IGNORE INTO customs_admin_user_credentials\s*\(user_id, email, verifier\)\s*SELECT user_id, email, verifier\s*FROM customs_admin_credentials/i,
    );
    expect(db.migratedCredential).toEqual(db.legacyCredential);
    expect(migration).not.toMatch(/DROP\s+TABLE\s+customs_admin_credentials/i);
    expect(migration).not.toMatch(/(?:UPDATE|DELETE\s+FROM)\s+customs_admin_credentials/i);
    expect(migration).not.toMatch(/(?:UPDATE|DELETE\s+FROM)\s+customs_admin_sessions/i);
    expect(migration).toContain('FROM customs_admin_credentials');
    expect(migration).not.toMatch(/DROP\s+TABLE\s+customs_admin_sessions/i);

    // Verify the migrated verifier is readable through the same query used by
    // the production challenge/login handlers.
    const challengeResponse = await handleAuthApi(
      new Request('https://mobile.darbandicommercial.ir/api/auth/challenge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.10' },
        body: JSON.stringify({ email: 'owner@example.test' }),
      }),
      db as unknown as AuthD1Database,
    );
    expect(challengeResponse?.status).toBe(200);
    const challenge = await challengeResponse!.json() as {
      challenge_id: string; challenge: string;
    };

    const challengeHash = Array.from(new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(challenge.challenge),
    )), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const verifierHash = verifier.split('$')[3];
    const hmacKey = await crypto.subtle.importKey(
      'raw', hexToBytes(verifierHash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    const proof = Array.from(new Uint8Array(await crypto.subtle.sign(
      'HMAC', hmacKey,
      new TextEncoder().encode('customs-os:login:' + challenge.challenge_id + ':' + challengeHash),
    )), (byte) => byte.toString(16).padStart(2, '0')).join('');

    const loginResponse = await handleAuthApi(
      new Request('https://mobile.darbandicommercial.ir/api/auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': '192.0.2.10',
          cookie: '',
        },
        body: JSON.stringify({
          email: 'owner@example.test',
          challenge_id: challenge.challenge_id,
          proof,
        }),
      }),
      db as unknown as AuthD1Database,
    );
    expect(loginResponse?.status).toBe(200);
    const login = await loginResponse!.json() as { authenticated?: boolean; user?: { id?: string } };
    expect(login.authenticated).toBe(true);
    expect(login.user?.id).toBe('owner-user-id');
    const setCookie = loginResponse!.headers.get('set-cookie') || '';
    expect(setCookie).toContain('__Secure-customs_os_session=');
    expect(setCookie).toContain('Domain=darbandicommercial.ir');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    const cookiePair = setCookie.split(';')[0];

    const sessionResponse = await handleAuthApi(
      new Request('https://darbandicommercial.ir/api/auth/session', {
        method: 'GET',
        headers: { cookie: cookiePair },
      }),
      db as unknown as AuthD1Database,
    );
    expect(sessionResponse?.status).toBe(200);
    const session = await sessionResponse!.json() as { authenticated?: boolean; user?: { id?: string } };
    expect(session.authenticated).toBe(true);
    expect(session.user?.id).toBe('owner-user-id');
  });
});
