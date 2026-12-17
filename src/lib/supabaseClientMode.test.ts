import { describe, expect, it } from 'vitest';
import { shouldCreateLegacySupabaseClient } from './supabaseClientMode';

describe('shouldCreateLegacySupabaseClient', () => {
  it('does not initialize Supabase on Cloudflare D1 hosts even if legacy keys exist', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: true,
      url: 'https://example.supabase.co',
      anonKey: 'public-anon-key',
    })).toBe(false);
  });

  it('does not initialize Supabase when the build has no anon key', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: false,
      url: 'https://example.supabase.co',
      anonKey: '',
    })).toBe(false);
  });

  it('keeps the legacy client available for explicitly configured non-D1 environments', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: false,
      url: 'https://example.supabase.co',
      anonKey: 'public-anon-key',
    })).toBe(true);
  });
});
