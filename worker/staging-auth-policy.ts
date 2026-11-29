export const STAGING_LOGIN_MAX_ATTEMPTS = 5;
export const STAGING_LOGIN_WINDOW_SECONDS = 10 * 60;
export const STAGING_LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

const WINDOW_EXPIRED = [
  'julianday(customs_admin_login_attempts.window_started_at) IS NULL',
  '(julianday(excluded.window_started_at) - julianday(customs_admin_login_attempts.window_started_at)) * 86400 >= ?',
  '(customs_admin_login_attempts.locked_until IS NOT NULL AND customs_admin_login_attempts.locked_until <= excluded.window_started_at)',
].join(' OR ');

export const STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL = `
INSERT INTO customs_admin_login_attempts (ip_hash, window_started_at, attempts, locked_until)
VALUES (?, ?, 1, NULL)
ON CONFLICT(ip_hash) DO UPDATE SET
  attempts = CASE WHEN (${WINDOW_EXPIRED}) THEN 1
    ELSE customs_admin_login_attempts.attempts + 1 END,
  window_started_at = CASE WHEN (${WINDOW_EXPIRED}) THEN excluded.window_started_at
    ELSE customs_admin_login_attempts.window_started_at END,
  locked_until = CASE
    WHEN (${WINDOW_EXPIRED}) THEN NULL
    WHEN customs_admin_login_attempts.attempts + 1 >= ? THEN ?
    ELSE customs_admin_login_attempts.locked_until
  END
RETURNING attempts, locked_until
`;

export function isStagingLoginLocked(lockedUntil: string | null | undefined, now = Date.now()): boolean {
  if (!lockedUntil) return false;
  const expiresAt = Date.parse(lockedUntil);
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function buildStagingSessionCookie(
  cookieName: string,
  value: string,
  maxAgeSeconds: number,
  hostname: string,
): string {
  const host = hostname.trim().toLowerCase();
  const belongsToPrimaryDomain = host === 'darbandicommercial.ir' || host.endsWith('.darbandicommercial.ir');
  const domainAttribute = belongsToPrimaryDomain ? '; Domain=.darbandicommercial.ir' : '';
  const safeMaxAge = Number.isFinite(maxAgeSeconds) ? Math.max(0, Math.floor(maxAgeSeconds)) : 0;
  return `${cookieName}=${value}${domainAttribute}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${safeMaxAge}`;
}
