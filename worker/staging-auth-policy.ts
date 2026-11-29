import { AUTH_SESSION_COOKIE_NAME, buildAuthSessionCookie } from './auth-session-cookie';
import {
  AUTH_FAILED_LOGIN_ATTEMPT_UPSERT_SQL,
  AUTH_LOGIN_LOCKOUT_MS,
  AUTH_LOGIN_MAX_ATTEMPTS,
  AUTH_LOGIN_WINDOW_SECONDS,
  getLoginLockRetrySeconds,
} from './auth-login-policy';

export { AUTH_SESSION_COOKIE_NAME };

export const STAGING_LOGIN_MAX_ATTEMPTS = AUTH_LOGIN_MAX_ATTEMPTS;
export const STAGING_LOGIN_WINDOW_SECONDS = AUTH_LOGIN_WINDOW_SECONDS;
export const STAGING_LOGIN_LOCKOUT_MS = AUTH_LOGIN_LOCKOUT_MS;
export const STAGING_FAILED_LOGIN_ATTEMPT_UPSERT_SQL = AUTH_FAILED_LOGIN_ATTEMPT_UPSERT_SQL;
export { getLoginLockRetrySeconds };

export function buildStagingSessionCookie(value: string, maxAgeSeconds: number): string {
  return buildAuthSessionCookie(value, maxAgeSeconds);
}
