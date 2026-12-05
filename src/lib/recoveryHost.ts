export const isCloudflareRecoveryHost = (): boolean => isCloudflareStagingHost();

// Production authentication is owned by the Customs Cloudflare Worker and its
// D1 database. Keep the staging hostname as an isolated D1 auth target as well.
export const isCloudflareD1AuthHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname.toLowerCase();
  return isCloudflareStagingHost() || [
    'darbandicommercial.ir',
    'www.darbandicommercial.ir',
    'mobile.darbandicommercial.ir',
    'chat.darbandicommercial.ir',
    'reminders.darbandicommercial.ir',
  ].includes(hostname);
};

// Only the isolated workers.dev hostname points at the migration staging Worker.
// Production custom domains use the production Worker and its D1 authentication DB.
export const isCloudflareStagingHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname.toLowerCase();
  return hostname.startsWith('customs-os-migration-staging.') &&
    hostname.endsWith('.workers.dev');
};
