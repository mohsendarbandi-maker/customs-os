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

  it('sets the parent-domain cookie on primary-domain hosts and clears it on logout', () => {
    const cookie = buildStagingSessionCookie('customs_os_stage_session', 'opaque', 43200, 'mobile.darbandicommercial.ir');
    expect(cookie).toContain('Domain=.darbandicommercial.ir');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(buildStagingSessionCookie('customs_os_stage_session', '', 0, 'darbandicommercial.ir')).toContain('Max-Age=0');
  });

  it('does not send an invalid parent-domain cookie from workers.dev', () => {
    const cookie = buildStagingSessionCookie('customs_os_stage_session', 'opaque', 43200, 'customs-os-migration-staging.mohsen-darbandi.workers.dev');
    expect(cookie).not.toContain('Domain=');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
  });

  it('uses an additive D1 migration and wires the policy into the live Worker route', () => {
    const worker = readFileSync(new URL('./migration-staging.ts', import.meta.url), 'utf8');
    const migration = readFileSync(new URL('../supabase/migrations-cloudflare/0010_auth_login_lockout.sql', import.meta.url), 'utf8');
    expect(worker).toContain('STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL');
    expect(worker).toContain('STAGING_LOGIN_MAX_ATTEMPTS');
    expect(worker).toContain('isStagingLoginLocked(previous?.locked_until, now)');
    expect(worker).toContain('setCookie(token, SESSION_HOURS * 60 * 60, url.hostname)');
    expect(migration).toContain('ALTER TABLE customs_admin_login_attempts ADD COLUMN locked_until TEXT');
    expect(migration).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM)\b/i);
  });
});
