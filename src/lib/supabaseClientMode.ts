export interface LegacySupabaseClientConfig {
  usesCloudflareD1: boolean;
  url?: string | null;
  anonKey?: string | null;
}

/**
 * The Supabase SDK is a compatibility bridge only. D1-native hosts must never
 * construct it, and other hosts need both public configuration values.
 */
export const shouldCreateLegacySupabaseClient = ({
  usesCloudflareD1,
  url,
  anonKey,
}: LegacySupabaseClientConfig): boolean =>
  !usesCloudflareD1 && Boolean(url?.trim() && anonKey?.trim());
