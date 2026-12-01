const CLOUDFLARE_CUSTOM_DOMAINS = new Set([
  'darbandicommercial.ir',
  'www.darbandicommercial.ir',
  'mobile.darbandicommercial.ir',
  'chat.darbandicommercial.ir',
  'reminders.darbandicommercial.ir',
]);

const isMigrationStagingHostname = (hostname: string): boolean =>
  (
    hostname.startsWith('customs-os-migration-staging.') ||
    hostname.startsWith('customs-os-migration-staging-isolated.')
  ) &&
  hostname.endsWith('.workers.dev');

/** True only when the isolated migration Worker host is active. */
export const isCloudflareMigrationStagingHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  return isMigrationStagingHostname(window.location.hostname.toLowerCase());
};

/**
 * Returns true when the current browser host must use the same-origin
 * Cloudflare Worker/D1 runtime. Local development hosts intentionally remain
 * outside Cloudflare mode.
 */
export const isCloudflareMode = (): boolean => {
  if (typeof window === 'undefined') return false;

  const hostname = window.location.hostname.toLowerCase();
  return CLOUDFLARE_CUSTOM_DOMAINS.has(hostname) || isMigrationStagingHostname(hostname);
};


/**
 * Compatibility predicate for modules with Cloudflare-native D1 adapters.
 * Includes the isolated migration Worker host and the configured Cloudflare
 * custom domains; never enables a legacy Supabase path on those hosts.
 */
export const isCloudflareStagingHost = (): boolean => isCloudflareMode();
