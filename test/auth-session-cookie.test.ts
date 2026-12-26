import { describe, expect, it } from 'vitest';
import {
  AUTH_SESSION_COOKIE_DOMAIN,
  AUTH_SESSION_COOKIE_NAME,
  SHARED_AUTH_SESSION_COOKIE_NAME,
  buildAuthSessionCookie,
  buildLegacyAuthSessionCookie,
  buildSharedAuthSessionCookie,
  isProductionAuthCookieHost,
  readAuthSessionToken,
} from '../worker/auth-session-cookie';

const token = 'ab'.repeat(32);

describe('Cloudflare D1 shared production auth cookie', () => {
  it('shares one Secure HttpOnly cookie between the apex and first-party subdomains', () => {
    const hosts = [
      'darbandicommercial.ir',
      'www.darbandicommercial.ir',
      'mobile.darbandicommercial.ir',
      'chat.darbandicommercial.ir',
      'reminders.darbandicommercial.ir',
    ];

    for (const host of hosts) {
      expect(isProductionAuthCookieHost(host)).toBe(true);
      const cookie = buildAuthSessionCookie(token, 3600, host);
      expect(cookie).toContain(SHARED_AUTH_SESSION_COOKIE_NAME + '=' + token);
      expect(cookie).toContain('Domain=' + AUTH_SESSION_COOKIE_DOMAIN);
      expect(cookie).toContain('Path=/');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).not.toContain('Domain=mobile.darbandicommercial.ir');
      expect(cookie).not.toContain(AUTH_SESSION_COOKIE_NAME + '=');
    }
  });

  it('accepts a shared session cookie on the desktop host after login on the mobile host', () => {
    const setCookie = buildAuthSessionCookie(token, 3600, 'mobile.darbandicommercial.ir');
    const cookiePair = setCookie.split(';')[0];
    const desktopRequest = new Request('https://darbandicommercial.ir/api/auth/session', {
      headers: { cookie: cookiePair },
    });

    expect(readAuthSessionToken(desktopRequest)).toBe(token);
  });

  it('continues accepting an existing host-only cookie during migration', () => {
    const legacy = buildLegacyAuthSessionCookie(token, 3600);
    const request = new Request('https://darbandicommercial.ir/api/auth/session', {
      headers: { cookie: legacy.split(';')[0] },
    });

    expect(legacy).toContain(AUTH_SESSION_COOKIE_NAME + '=' + token);
    expect(legacy).not.toContain('Domain=');
    expect(readAuthSessionToken(request)).toBe(token);
  });

  it('keeps staging and non-production cookies host-only', () => {
    const cookie = buildAuthSessionCookie(token, 3600, 'customs-os-migration-staging.example.workers.dev');

    expect(isProductionAuthCookieHost('customs-os-migration-staging.example.workers.dev')).toBe(false);
    expect(cookie).toContain(AUTH_SESSION_COOKIE_NAME + '=' + token);
    expect(cookie).not.toContain(SHARED_AUTH_SESSION_COOKIE_NAME + '=');
    expect(cookie).not.toContain('Domain=');
  });

  it('expires both shared and legacy cookies without exposing the token', () => {
    expect(buildSharedAuthSessionCookie('', 0)).toContain('Max-Age=0');
    expect(buildLegacyAuthSessionCookie('', 0)).toContain('Max-Age=0');
    expect(buildSharedAuthSessionCookie('', 0)).not.toContain(token);
  });
});
