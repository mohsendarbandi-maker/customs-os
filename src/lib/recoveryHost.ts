const CLOUDFLARE_CUSTOM_DOMAINS = new Set([
  'darbandicommercial.ir',
  'www.darbandicommercial.ir',
  'mobile.darbandicommercial.ir',
  'chat.darbandicommercial.ir',
  'reminders.darbandicommercial.ir',
]);

/**
 * Returns true when the current browser host must use the same-origin
 * Cloudflare Worker/D1 runtime. Local development hosts intentionally remain
 * outside Cloudflare mode.
 */
export const isCloudflareMode = (): boolean => {
  if (typeof window === 'undefined') return false;

  const hostname = window.location.hostname.toLowerCase();
  return CLOUDFLARE_CUSTOM_DOMAINS.has(hostname) ||
    (hostname.startsWith('customs-os-migration-staging.') &&
      hostname.endsWith('.workers.dev'));
};
