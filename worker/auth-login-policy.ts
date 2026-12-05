export const AUTH_LOGIN_MAX_ATTEMPTS = 5;
export const AUTH_LOGIN_WINDOW_SECONDS = 10 * 60;
export const AUTH_LOGIN_LOCKOUT_MS = 15 * 60 * 1000;

// Atomically reserves a login attempt before PBKDF2. At attempt five the
// existing window_started_at becomes the lockout start; no schema change is needed.
const WINDOW_EXPIRED = [
  '(julianday(excluded.window_started_at) - julianday(customs_os_auth_login_attempts.window_started_at)) * 86400 >= ?',
].join('');

export const AUTH_LOGIN_ATTEMPT_RESERVE_SQL = `
INSERT INTO customs_os_auth_login_attempts (ip_hash, window_started_at, attempts)
VALUES (?, ?, 1)
ON CONFLICT(ip_hash) DO UPDATE SET
  attempts = CASE WHEN (${WINDOW_EXPIRED}) THEN 1
    ELSE customs_os_auth_login_attempts.attempts + 1 END,
  window_started_at = CASE
    WHEN (${WINDOW_EXPIRED}) OR (customs_os_auth_login_attempts.attempts + 1 = ?)
    THEN excluded.window_started_at
    ELSE customs_os_auth_login_attempts.window_started_at END
RETURNING attempts, window_started_at
`;

// Backward-compatible name for the Staging policy facade.
export const AUTH_FAILED_LOGIN_ATTEMPT_UPSERT_SQL = AUTH_LOGIN_ATTEMPT_RESERVE_SQL;

export function getLoginLockRetrySeconds(
  attempts: number,
  windowStartedAt: string | null | undefined,
  now = Date.now(),
): number {
  if (attempts < AUTH_LOGIN_MAX_ATTEMPTS) return 0;
  const startedAt = Date.parse(windowStartedAt || '');
  if (!Number.isFinite(startedAt)) return Math.ceil(AUTH_LOGIN_LOCKOUT_MS / 1000);
  const remaining = AUTH_LOGIN_LOCKOUT_MS - (now - startedAt);
  return remaining > 0 ? Math.max(1, Math.ceil(remaining / 1000)) : 0;
}
