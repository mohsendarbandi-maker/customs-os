export const AUTH_SESSION_COOKIE_NAME = '__Host-customs_os_session';
export const SHARED_AUTH_SESSION_COOKIE_NAME = '__Secure-customs_os_session';
export const AUTH_SESSION_COOKIE_DOMAIN = 'darbandicommercial.ir';
export const AUTH_SESSION_LIFETIME_SECONDS = 12 * 60 * 60;

const PRODUCTION_AUTH_HOSTS = new Set([
  'darbandicommercial.ir',
  'www.darbandicommercial.ir',
  'mobile.darbandicommercial.ir',
  'chat.darbandicommercial.ir',
  'reminders.darbandicommercial.ir',
]);

const isSafeToken = (value: string): boolean => /^[0-9a-f]{64}$/i.test(value);
const safeToken = (value: string): string => value && isSafeToken(value) ? value : '';
const safeMaxAge = (value: number): number => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;

export function isProductionAuthCookieHost(hostname: string): boolean {
  return PRODUCTION_AUTH_HOSTS.has(String(hostname || '').toLowerCase());
}

export function buildLegacyAuthSessionCookie(value: string, maxAgeSeconds: number): string {
  // Retained for sessions issued before the shared-cookie rollout and isolated staging.
  return `${AUTH_SESSION_COOKIE_NAME}=${safeToken(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${safeMaxAge(maxAgeSeconds)}`;
}

export function buildSharedAuthSessionCookie(value: string, maxAgeSeconds: number): string {
  // The Secure cookie is shared only by the first-party production hosts. It remains
  // HttpOnly and host-restricted to this registrable domain; no token enters JS storage.
  return `${SHARED_AUTH_SESSION_COOKIE_NAME}=${safeToken(value)}; Domain=${AUTH_SESSION_COOKIE_DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${safeMaxAge(maxAgeSeconds)}`;
}

export function buildAuthSessionCookie(value: string, maxAgeSeconds: number, hostname = ''): string {
  return isProductionAuthCookieHost(hostname)
    ? buildSharedAuthSessionCookie(value, maxAgeSeconds)
    : buildLegacyAuthSessionCookie(value, maxAgeSeconds);
}

export function readAuthSessionToken(request: Request): string | null {
  const cookies = new Map<string, string>();
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    cookies.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }

  // Prefer the shared production session. Fall back to the old __Host cookie so
  // existing desktop/mobile sessions continue to work until they expire or re-login.
  for (const name of [SHARED_AUTH_SESSION_COOKIE_NAME, AUTH_SESSION_COOKIE_NAME]) {
    const value = cookies.get(name);
    if (value && isSafeToken(value)) return value;
  }
  return null;
}
