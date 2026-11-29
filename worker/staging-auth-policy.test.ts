import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildStagingSessionCookie,
  isStagingLoginLocked,
  STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL,
  STAGING_LOGIN_LOCKOUT_MS,
  STAGING_LOGIN_MAX_ATTEMPTS,
} from './staging-auth-policy';

describe('Cloudflare staging authentication policy', () => {
  it('locks after exactly five failed attempts and uses a temporary fifteen-minute lock', () => {
    expect(STAGING_LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(STAGING_LOGIN_LOCKOUT_MS).toBe(15 * 60 * 1000);
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).toContain('attempts + 1 >= ?');
    expect(STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL).toContain('RETURNING attempts, locked_until');
  });

  it('keeps a lock active only until its stored expiry', () => {
    const now = Date.parse('2026-11-29T12:00:00.000Z');
    expect(isStagingLoginLocked('2026-11-29T12:14:59.000Z', now)).toBe(true);
    const expiresAt = Date.parse('2026-11-29T12:15:00.000Z');
    expect(isStagingLoginLocked('2026-11-29T12:15:00.000Z', expiresAt)).toBe(false);
    expect(isStagingLoginLocked(null, now)).toBe(false);
  });

  it('uses one host-only HttpOnly cookie name and clears it on logout', () => {
    const cookie = buildStagingSessionCookie('opaque', 43200);
    expect(cookie).toContain('__Host-customs_os_session=opaque');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Domain=');
    expect(buildStagingSessionCookie('', 0)).toContain('Max-Age=0');
  });

  it('uses an additive D1 migration and wires the policy into the live Worker route', () => {
    const worker = readFileSync(new URL('./migration-staging.ts', import.meta.url), 'utf8');
    const migration = readFileSync(new URL('../supabase/migrations-cloudflare/0011_auth_login_lockout.sql', import.meta.url), 'utf8');
    expect(worker).toContain('STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL');
    expect(worker).toContain('STAGING_LOGIN_MAX_ATTEMPTS');
    expect(worker).toContain('isStagingLoginLocked(previous?.locked_until, now)');
    expect(worker).toContain('setCookie(token, SESSION_HOURS * 60 * 60)');
    expect(migration).toContain('ALTER TABLE customs_admin_login_attempts ADD COLUMN locked_until TEXT');
    expect(migration).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM)\b/i);
  });

  it('prepares an additive D1 credentials table linked to the imported profile identity', () => {
    const migration = readFileSync(new URL('../supabase/migrations-cloudflare/0015_admin_password_credentials.sql', import.meta.url), 'utf8');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS customs_admin_credentials');
    expect(migration).toContain('email TEXT PRIMARY KEY COLLATE NOCASE');
    expect(migration).toContain('FOREIGN KEY (user_id) REFERENCES profiles(id)');
    expect(migration).not.toMatch(/\\b(DROP|TRUNCATE|DELETE FROM)\\b/i);
  });

});