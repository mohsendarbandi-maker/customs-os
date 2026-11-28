import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCloudflareMode } from './recoveryHost';

const setHostname = (hostname: string) => {
  vi.stubGlobal('window', { location: { hostname } });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare mode host detection', () => {
  it.each([
    'darbandicommercial.ir',
    'www.darbandicommercial.ir',
    'mobile.darbandicommercial.ir',
    'chat.darbandicommercial.ir',
    'reminders.darbandicommercial.ir',
    'customs-os-migration-staging.mohsen-darbandi.workers.dev',
    'customs-os-migration-staging.example.workers.dev',
  ])('enables Cloudflare mode on %s', (hostname) => {
    setHostname(hostname);
    expect(isCloudflareMode()).toBe(true);
  });

  it('matches configured custom domains case-insensitively', () => {
    setHostname('WWW.DARBANDICOMMERCIAL.IR');
    expect(isCloudflareMode()).toBe(true);
  });

  it.each([
    'localhost',
    '127.0.0.1',
    'customs.mohsen-darbandi.workers.dev',
    'darbandicommercial.ir.example.com',
    'customs-os-migration-staging.example.workers.dev.attacker.test',
    'example-customs-os-migration-staging.example.workers.dev',
  ])('keeps %s outside Cloudflare mode', (hostname) => {
    setHostname(hostname);
    expect(isCloudflareMode()).toBe(false);
  });

  it('returns false when executed without a browser window', () => {
    vi.stubGlobal('window', undefined);
    expect(isCloudflareMode()).toBe(false);
  });
});
