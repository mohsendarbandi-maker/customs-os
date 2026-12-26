import type { SupabaseClient } from '@supabase/supabase-js';

// Compatibility surface for modules that have not yet been migrated to D1 APIs.
// This module deliberately does not instantiate the Supabase SDK, read any
// Supabase environment variables, or send requests to an external data service.
export const SUPABASE_AUTH_STORAGE_KEY = 'customs-os-auth-v3';

const unavailableMessage =
  'این بخش هنوز به API بومی Cloudflare Worker/D1 منتقل نشده است و دسترسی به سرویس قدیمی غیرفعال است.';

export const supabase = new Proxy({} as SupabaseClient, {
  get(_target, property) {
    // Avoid Promise/inspection probes accidentally triggering the compatibility error.
    if (property === 'then' || property === Symbol.toStringTag) return undefined;
    throw new Error(unavailableMessage);
  },
});
