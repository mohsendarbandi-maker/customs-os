export const AUTH_SESSION_COOKIE_NAME = '__Host-customs_os_session';
export const AUTH_SESSION_LIFETIME_SECONDS = 12 * 60 * 60;

export function buildAuthSessionCookie(value: string, maxAgeSeconds: number): string {
  const safeValue = value && /^[0-9a-f]{64}$/i.test(value) ? value : '';
  const safeMaxAge = Number.isFinite(maxAgeSeconds) ? Math.max(0, Math.floor(maxAgeSeconds)) : 0;
  // __Host cookies are host-only: Secure, Path=/, and never a Domain attribute.
  return `${AUTH_SESSION_COOKIE_NAME}=${safeValue}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${safeMaxAge}`;
}

export function readAuthSessionToken(request: Request): string | null {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    if (part.slice(0, separator).trim() !== AUTH_SESSION_COOKIE_NAME) continue;
    const value = part.slice(separator + 1).trim();
    return /^[0-9a-f]{64}$/i.test(value) ? value : null;
  }
  return null;
}
