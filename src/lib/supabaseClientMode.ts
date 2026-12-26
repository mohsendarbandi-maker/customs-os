export interface LegacySupabaseClientConfig {
  usesCloudflareD1: boolean;
  url?: string | null;
  anonKey?: string | null;
}

/**
 * The browser must never construct a Supabase client in any environment.
 * All application requests are routed to first-party Cloudflare Worker/D1 APIs.
 */
export const shouldCreateLegacySupabaseClient = (
  _config: LegacySupabaseClientConfig,
): boolean => false;
