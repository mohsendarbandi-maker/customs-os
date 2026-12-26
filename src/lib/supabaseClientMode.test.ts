import { describe, expect, it } from 'vitest';
import { shouldCreateLegacySupabaseClient } from './supabaseClientMode';

describe('shouldCreateLegacySupabaseClient', () => {
  it('never initializes Supabase on Cloudflare D1 hosts', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: true,
      url: 'https://example.supabase.co',
      anonKey: 'public-anon-key',
    })).toBe(false);
  });

  it('never initializes Supabase even if legacy URL and key are supplied', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: false,
      url: 'https://example.supabase.co',
      anonKey: 'public-anon-key',
    })).toBe(false);
  });

  it('never initializes Supabase when credentials are absent', () => {
    expect(shouldCreateLegacySupabaseClient({
      usesCloudflareD1: false,
      url: null,
      anonKey: null,
    })).toBe(false);
  });
});
