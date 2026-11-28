import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  removeAuthSession: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: mocks.createClient,
}));

vi.mock('./authStorage', () => ({
  authSessionStorage: { removeItem: mocks.removeAuthSession },
}));

describe('lazy legacy Supabase compatibility facade', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.createClient.mockReset();
  });

  it('clears a previous persisted session before native Cloudflare auth modules can use the compatibility facade', async () => {
    vi.stubEnv('VITE_CUSTOMS_AUTH_BACKEND', 'cloudflare');
    const localValues = new Map([['customs-os-auth-v3', 'legacy-local-session']]);
    const sessionValues = new Map([['customs-os-auth-v3', 'legacy-session-session']]);
    const local = {
      getItem: (key: string) => localValues.get(key) ?? null,
      setItem: (key: string, value: string) => { localValues.set(key, value); },
      removeItem: (key: string) => { localValues.delete(key); },
    };
    const session = {
      getItem: (key: string) => sessionValues.get(key) ?? null,
      setItem: (key: string, value: string) => { sessionValues.set(key, value); },
      removeItem: (key: string) => { sessionValues.delete(key); },
    };
    vi.stubGlobal('window', { location: { hostname: 'darbandicommercial.ir' } });
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    mocks.removeAuthSession.mockResolvedValue(undefined);

    try {
      await import('./supabase');

      expect(localValues.has('customs-os-auth-v3')).toBe(false);
      expect(sessionValues.has('customs-os-auth-v3')).toBe(false);
      expect(mocks.removeAuthSession).toHaveBeenCalledWith('customs-os-auth-v3');
      expect(mocks.createClient).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('does not create an Auth client when the facade is only imported', async () => {
    const auth = { onAuthStateChange: vi.fn() };
    const client = {
      auth,
      from: vi.fn(function (this: unknown, table: string) {
        return this === client ? 'query:' + table : 'wrong receiver';
      }),
    };
    mocks.createClient.mockReturnValue(client);

    const { supabase } = await import('./supabase');

    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(supabase.from('profiles')).toBe('query:profiles');
    expect(mocks.createClient).toHaveBeenCalledTimes(1);
    expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1);

    // Every subsequent access reuses the same client and listener.
    expect(supabase.auth).toBe(auth);
    expect(supabase.from('shipments')).toBe('query:shipments');
    expect(mocks.createClient).toHaveBeenCalledTimes(1);
    expect(auth.onAuthStateChange).toHaveBeenCalledTimes(1);
  });
});
