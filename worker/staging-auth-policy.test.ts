import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildStagingSessionCookie,
  getLoginLockRetrySeconds,
  STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL,
  STAGING_LOGIN_LOCKOUT_MS,
  STAGING_LOGIN_MAX_ATTEMPTS,
  STAGING_LOGIN_WINDOW_SECONDS,
} from './staging-auth-policy';

describe('Cloudflare D1 authentication policy', () => {
  it('uses the five-attempt, ten-minute window and fifteen-minute lockout policy', () => {
    expect(STAGING_LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(STAGING_LOGIN_WINDOW_SECONDS).toBe(10 * 60);
    expect(STAGING_LOGIN_LOCKOUT_MS).toBe(15 * 60 * 1000);
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).toContain('ON CONFLICT(ip_hash)');
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).toContain('attempts + 1 = ?');
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).toContain('RETURNING attempts, window_started_at');
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).not.toContain('locked_until');
  });

  it('calculates lockout from existing window_started_at without a schema extension', () => {
    const now = Date.parse('2026-11-29T12:00:00.000Z');
    expect(getLoginLockRetrySeconds(4, new Date(now).toISOString(), now)).toBe(0);
    expect(getLoginLockRetrySeconds(5, new Date(now).toISOString(), now)).toBe(900);
    expect(getLoginLockRetrySeconds(5, new Date(now - 14 * 60 * 1000).toISOString(), now)).toBe(60);
    expect(getLoginLockRetrySeconds(5, new Date(now - 15 * 60 * 1000).toISOString(), now)).toBe(0);
  });

  it('uses one host-only HttpOnly cookie name and clears it on logout', () => {
    const cookie = buildStagingSessionCookie('a'.repeat(64), 43200);
    expect(cookie).toContain('__Host-customs_os_session=');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Domain=');
    expect(buildStagingSessionCookie('', 0)).toContain('Max-Age=0');
  });

  it('routes Staging through the shared D1 challenge API and keeps PBKDF2 client-side', () => {
    const worker = readFileSync(new URL('./migration-staging.ts', import.meta.url), 'utf8');
    const authApi = readFileSync(new URL('./auth-api.ts', import.meta.url), 'utf8');
    const passwordApi = readFileSync(new URL('./auth-password.ts', import.meta.url), 'utf8');
    expect(worker).toContain('handleAuthApi(request, env.MIGRATION_DB, url)');

    const reservationAt = authApi.indexOf('attemptReservation = await database.prepare(');
    const proofAt = authApi.indexOf('proofMatches = await verifyPasswordProof(');
    expect(reservationAt).toBeGreaterThan(0);
    expect(proofAt).toBeGreaterThan(reservationAt);
    expect(authApi).toContain("if (url.pathname === '/api/auth/challenge') return handleChallenge(request, database, url);");
    expect(authApi).toContain('customs_os_auth_challenges');
    expect(authApi).toContain('consumed_at IS NULL');
    expect(authApi).toContain('challenge.ip_hash === ipHash');
    expect(authApi).toContain("Object.prototype.hasOwnProperty.call(body, 'password')");
    expect(passwordApi).toContain('AUTH_PASSWORD_PARAMETERS.iterations');
    expect(passwordApi).toContain('verifyPasswordProof');
    expect(passwordApi).toContain("'HMAC'");
    expect(authApi).toContain('customs_os_auth_login_attempts');
    expect(authApi).not.toContain('verifyPassword(password');
    expect(authApi).not.toContain('AUTH_PEPPER');
  });

  it('keeps the existing additive admin-credential migration non-destructive', () => {
    const migration = readFileSync(new URL('../supabase/migrations-cloudflare/0015_admin_password_credentials.sql', import.meta.url), 'utf8');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS customs_admin_credentials');
    expect(migration).toContain('email TEXT PRIMARY KEY COLLATE NOCASE');
    expect(migration).toContain('FOREIGN KEY (user_id) REFERENCES profiles(id)');
    expect(migration).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM)\b/i);
  });
});
