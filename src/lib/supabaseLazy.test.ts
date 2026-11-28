import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: mocks.createClient,
}));

describe('lazy legacy Supabase compatibility facade', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.createClient.mockReset();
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
