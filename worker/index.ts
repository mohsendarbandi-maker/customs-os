import { resolveCloudflareAuthSession } from './cloudflare-auth-session';
import { handleAuthApi } from './auth-api';
import { resolveCloudflareAuthProfile, type CloudflareAppDatabase } from './cloudflare-auth-profile';
import { handleShipmentsApi, type ShipmentsD1Database } from './shipments-api';
import { handleCasesApi, type CasesD1Database } from './cases-api';
import { handleCaseSelectorApi, type CaseSelectorD1Database } from './case-selector-api';
import { handleClientsApi, type ClientD1Database } from './clients-api';
import { handleRegistrationOrdersApi, type RegistrationOrderD1Database } from './registration-orders-api';
import { handleFileManagerApi, type FileManagerD1Database } from './file-manager-api';
import { getFileManagerArchiveStatus, handleFileManagerUpload } from './file-manager-upload-api';
import { handleTelegramFileDownload } from './telegram-files-api';
import { handleChatApi } from './chat-api';
import { handleMessengerApi, handleMessengerWebhook } from './messenger-api';

export interface Env {
  ASSETS: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
  CUSTOMS_AUTH_DB: CloudflareAppDatabase;
  TURN_API_TOKEN_V2?: string;
  TURN_KEY_ID_V2?: string;
  TELEGRAM_BOT_TOKEN?: string;
  MESSENGER_CREDENTIALS_ENCRYPTION_KEY?: string;
}

const BUILD_SIGNATURE = '20261107-ocean-adaptive-mobile-v5';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});


type ExternalJson = Record<string, any>;

async function fetchExternalJson(endpoint: string, provider: string): Promise<ExternalJson> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7500),
      });
      if (!response.ok) {
        throw new Error(`${provider} HTTP ${response.status}`);
      }
      const payload = await response.json() as ExternalJson;
      if (payload && (payload.error === true || typeof payload.reason === 'string')) {
        throw new Error(`${provider} returned unavailable model data`);
      }
      return payload;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${provider} unavailable`);
}

function maritimeJson(payload: unknown, status = 200, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Customs-OS-Proxy': 'cloudflare',
    },
  });
}


// OpenStreetMap tiles are proxied only on demand (no prefetch). Preserve upstream
// cache directives, identify this application, and send a valid first-party Referer.
async function serveMapTile(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/');
  if (parts.length !== 7 || parts[1] !== 'api' || parts[2] !== 'map' || parts[3] !== 'tiles') {
    return json({ error: 'آدرس کاشی نقشه معتبر نیست.' }, 400);
  }
  const zRaw = parts[4], xRaw = parts[5], yRaw = parts[6].endsWith('.png') ? parts[6].slice(0, -4) : '';
  const isDigits = (value: string, maxLength: number) => value.length > 0 && value.length <= maxLength && [...value].every((character) => character >= '0' && character <= '9');
  if (!isDigits(zRaw, 2) || !isDigits(xRaw, 8) || !isDigits(yRaw, 8)) return json({ error: 'آدرس کاشی نقشه معتبر نیست.' }, 400);
  const z = Number(zRaw);
  const x = Number(xRaw);
  const y = Number(yRaw);
  if (!Number.isInteger(z) || z < 0 || z > 19) {
    return json({ error: 'بزرگ‌نمایی نقشه خارج از محدوده مجاز است.' }, 400);
  }
  const dimension = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= dimension || y >= dimension) {
    return json({ error: 'مختصات کاشی نقشه معتبر نیست.' }, 400);
  }
  if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);

  const cacheKey = new Request(new URL(url.pathname, url.origin).toString(), { method: 'GET' });
  try {
    const cached = await caches.default.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Customs-Map-Cache', 'HIT');
      return new Response(request.method === 'HEAD' ? null : cached.body, { status: cached.status, statusText: cached.statusText, headers });
    }
  } catch (error) {
    console.warn('[Map tile] cache read unavailable:', error instanceof Error ? error.message : String(error));
  }

  const tileUrl = 'https://tile.openstreetmap.org/' + z + '/' + x + '/' + y + '.png';
  const incomingReferrer = request.headers.get('Referer');
  let referrer = new URL('/marine-conditions', url.origin).toString();
  try {
    if (incomingReferrer && new URL(incomingReferrer).origin === url.origin) referrer = incomingReferrer;
  } catch { /* use the stable first-party referrer */ }

  try {
    const upstream = await fetch(tileUrl, {
      method: 'GET',
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/png,*/*;q=0.8',
        'User-Agent': 'Customs OS/1.0 (+https://darbandicommercial.ir)',
        Referer: referrer,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      console.error('[Map tile] upstream returned HTTP', upstream.status, 'z=' + z + ' x=' + x + ' y=' + y);
      return new Response('Map tiles are temporarily unavailable.', {
        status: upstream.status === 404 ? 404 : 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '30', 'X-Customs-Map-Cache': 'BYPASS' },
      });
    }

    const contentType = upstream.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      console.error('[Map tile] upstream returned a non-image response:', contentType);
      return new Response('Map tiles are temporarily unavailable.', { status: 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    const headers = new Headers();
    for (const name of ['Content-Type', 'Cache-Control', 'ETag', 'Last-Modified', 'Expires', 'Vary']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    // Follow origin cache directives; use 7 days only when neither Cache-Control nor Expires exists.
    if (!headers.has('Cache-Control') && !headers.has('Expires')) headers.set('Cache-Control', 'public, max-age=604800, s-maxage=604800');
    headers.set('X-Customs-Map-Cache', 'MISS');
    const response = new Response(upstream.body, { status: 200, headers });
    try { await caches.default.put(cacheKey, response.clone()); }
    catch (error) { console.warn('[Map tile] cache write unavailable:', error instanceof Error ? error.message : String(error)); }
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) {
    console.error('[Map tile] upstream request failed:', error instanceof Error ? error.message : String(error));
    return new Response('Map tiles are temporarily unavailable.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '30' },
    });
  }
}

async function serveMaritimeConditions(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const latitudeRaw = url.searchParams.get('latitude');
  const longitudeRaw = url.searchParams.get('longitude');
  const latitude = latitudeRaw === null ? NaN : Number(latitudeRaw);
  const longitude = longitudeRaw === null ? NaN : Number(longitudeRaw);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 || latitude > 90 ||
    longitude < -180 || longitude > 180
  ) {
    return maritimeJson({ success: false, error: 'مختصات جغرافیایی معتبر نیست.' }, 400);
  }

  // Round coordinates to limit duplicate public-cache entries without visibly
  // changing port-level forecasts (roughly a 100 m grid).
  const lat = Math.round(latitude * 1000) / 1000;
  const lon = Math.round(longitude * 1000) / 1000;
  const cacheUrl = new URL('https://customs.mohsen-darbandi.workers.dev/api/maritime/conditions');
  cacheUrl.searchParams.set('latitude', lat.toFixed(3));
  cacheUrl.searchParams.set('longitude', lon.toFixed(3));
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

  try {
    const cached = await caches.default.match(cacheKey);
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Customs-Data-Cache', 'HIT');
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
  } catch (error) {
    console.warn('[Maritime API] cache read unavailable:', error instanceof Error ? error.message : String(error));
  }

  const weatherUrl = new URL('https://api.open-meteo.com/v1/forecast');
  weatherUrl.searchParams.set('latitude', lat.toFixed(3));
  weatherUrl.searchParams.set('longitude', lon.toFixed(3));
  weatherUrl.searchParams.set('current', [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
    'precipitation', 'weather_code', 'pressure_msl', 'wind_speed_10m',
    'wind_direction_10m', 'wind_gusts_10m',
  ].join(','));
  weatherUrl.searchParams.set('hourly', 'precipitation_probability');
  weatherUrl.searchParams.set('forecast_days', '2');
  weatherUrl.searchParams.set('timezone', 'auto');

  const marineUrl = new URL('https://marine-api.open-meteo.com/v1/marine');
  marineUrl.searchParams.set('latitude', lat.toFixed(3));
  marineUrl.searchParams.set('longitude', lon.toFixed(3));
  marineUrl.searchParams.set('current', [
    'wave_height', 'wave_direction', 'wave_period', 'wind_wave_height',
    'swell_wave_height', 'swell_wave_direction', 'sea_surface_temperature',
    'ocean_current_velocity', 'ocean_current_direction',
  ].join(','));
  marineUrl.searchParams.set('hourly', [
    'wave_height', 'wave_direction', 'wave_period', 'wind_wave_height',
    'swell_wave_height', 'sea_level_height_msl', 'ocean_current_velocity',
    'ocean_current_direction',
  ].join(','));
  marineUrl.searchParams.set('forecast_days', '2');
  marineUrl.searchParams.set('timezone', 'auto');

  const [weatherResult, marineResult] = await Promise.allSettled([
    fetchExternalJson(weatherUrl.toString(), 'Open-Meteo weather'),
    fetchExternalJson(marineUrl.toString(), 'Open-Meteo marine'),
  ]);
  const weatherPayload = weatherResult.status === 'fulfilled' ? weatherResult.value : null;
  const marinePayload = marineResult.status === 'fulfilled' ? marineResult.value : null;

  if (!weatherPayload) {
    console.error('[Maritime API] weather source failed:', weatherResult.status === 'rejected'
      ? (weatherResult.reason instanceof Error ? weatherResult.reason.message : String(weatherResult.reason))
      : 'no payload');
  }
  if (!marinePayload) {
    console.error('[Maritime API] marine source failed:', marineResult.status === 'rejected'
      ? (marineResult.reason instanceof Error ? marineResult.reason.message : String(marineResult.reason))
      : 'no payload');
  }

  if (!weatherPayload && !marinePayload) {
    return maritimeJson({
      success: false,
      error: 'سرویس‌های دادهٔ آب‌وهوا و دریا موقتاً پاسخ نمی‌دهند.',
      warnings: ['weather_unavailable', 'marine_unavailable'],
    }, 503);
  }

  const warnings: string[] = [];
  if (!weatherPayload) warnings.push('weather_unavailable');
  if (!marinePayload) warnings.push('marine_unavailable');

  const payload = {
    success: true,
    partial: warnings.length > 0,
    updated_at: new Date().toISOString(),
    location: { latitude: lat, longitude: lon },
    weather: weatherPayload ? {
      current: weatherPayload.current ?? null,
      current_units: weatherPayload.current_units ?? null,
      hourly: weatherPayload.hourly ?? null,
      hourly_units: weatherPayload.hourly_units ?? null,
      timezone: weatherPayload.timezone ?? null,
    } : null,
    marine: marinePayload ? {
      current: marinePayload.current ?? null,
      current_units: marinePayload.current_units ?? null,
      hourly: marinePayload.hourly ?? null,
      hourly_units: marinePayload.hourly_units ?? null,
      minutely_15: marinePayload.minutely_15 ?? null,
      minutely_15_units: marinePayload.minutely_15_units ?? null,
      timezone: marinePayload.timezone ?? null,
    } : null,
    sources: ['Open-Meteo Weather Forecast API', 'Open-Meteo Marine API'],
    warnings,
  };

  const response = maritimeJson(payload, 200, 'public, max-age=120, s-maxage=300');
  try {
    await caches.default.put(cacheKey, response.clone());
  } catch (error) {
    console.warn('[Maritime API] cache write unavailable:', error instanceof Error ? error.message : String(error));
  }
  const headers = new Headers(response.headers);
  headers.set('X-Customs-Data-Cache', 'MISS');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const webhookResponse = await handleMessengerWebhook(request, env.CUSTOMS_AUTH_DB, url, env);
    if (webhookResponse) return webhookResponse;
    if (url.pathname.startsWith('/api/auth/') && !env.CUSTOMS_AUTH_DB) {
      return json({ error: 'AUTH_DATABASE_UNAVAILABLE' }, 503);
    }
    const authResponse = await handleAuthApi(request, env.CUSTOMS_AUTH_DB, url);
    if (authResponse) return authResponse;
    if (url.pathname.startsWith('/api/auth/')) {
      return json({ error: 'AUTH_ROUTE_NOT_FOUND' }, 404);
    }

    // Internal chat and external messenger APIs are authenticated with the same
    // HttpOnly Cloudflare D1 session as the rest of the production workspace.
    if (url.pathname.startsWith('/api/chat/') || url.pathname.startsWith('/api/messenger/')) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile || !profile.is_active) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        if (url.pathname.startsWith('/api/chat/')) {
          return handleChatApi(request, env.CUSTOMS_AUTH_DB, url, profile);
        }
        const messengerResponse = await handleMessengerApi(request, env.CUSTOMS_AUTH_DB, url, profile, env);
        if (messengerResponse) return messengerResponse;
        return json({ ok: false, error: 'MESSENGER_ROUTE_NOT_FOUND' }, 404);
      } catch {
        return json({ ok: false, error: 'CHAT_OR_MESSENGER_API_UNAVAILABLE' }, 503);
      }
    }

    // Supabase-compatible API paths are retired. Return JSON instead of forwarding
    // traffic or allowing the SPA asset fallback to answer these requests.
    if (/^\/(?:auth|rest|storage|realtime|functions|graphql)\/v1(?:\/|$)/i.test(url.pathname)) {
      return json({ error: 'SERVICE_MOVED', message: 'این سرویس منتقل شده است' }, 410);
    }

    const isMessengerOrEdgePath =
      url.pathname === '/webhooks/messenger' || url.pathname.startsWith('/webhooks/messenger/') ||
      url.pathname === '/api/edge' || url.pathname.startsWith('/api/edge/');
    if (isMessengerOrEdgePath) {
      return json({ error: 'SERVICE_MIGRATING', message: 'در حال انتقال به Cloudflare' }, 503);
    }

    // The mobile-host auth bridge is a tiny static document, not the SPA shell.
    // It uses strict postMessage origin checks and never places session data in URLs.
    if (url.pathname === '/__auth-bridge.html' && ['GET', 'HEAD'].includes(request.method)) {
      const bridgeUrl = new URL(request.url);
      bridgeUrl.hostname = 'customs.mohsen-darbandi.workers.dev';
      bridgeUrl.search = '';
      bridgeUrl.hash = '';
      const upstream = await env.ASSETS.fetch(new Request(bridgeUrl, request));
      const headers = new Headers(upstream.headers);
      headers.set('Cache-Control', 'no-store, private');
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'no-referrer');
      headers.delete('X-Frame-Options');
      headers.set(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors https://darbandicommercial.ir https://www.darbandicommercial.ir; base-uri 'none'; form-action 'none'",
      );
      headers.set('Content-Type', 'text/html; charset=utf-8');
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      });
    }

    // Keep the mobile alias for genuine phone/tablet user agents only.
    // Desktop operating systems arriving here are redirected to the primary origin below.

    // Chat and Reminders remain aliases of the unified app; API requests stay on the Worker.
    const legacyHost = url.hostname.toLowerCase();
    const isLegacyAppOrigin = [
      'chat.darbandicommercial.ir',
      'reminders.darbandicommercial.ir',
    ].includes(legacyHost);
    const isLegacyIntegrationRequest =
      /^\/(?:auth|rest|storage|realtime|functions|graphql|api|webhooks)(?:\/|$)/i.test(url.pathname);

    // Redirect only actual phone/tablet document navigations from the primary
    // hostname to the dedicated mobile hostname. The mobile hostname itself
    // stays valid on all devices; asset and API requests retain their origin.
    const userAgent = request.headers.get('user-agent') || '';
    const isPhoneOrTablet = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(userAgent);
    const isMobileRequest = isPhoneOrTablet || request.headers.get('sec-ch-ua-mobile') === '?1';
    const isPrimaryDomain = legacyHost === 'darbandicommercial.ir' || legacyHost === 'www.darbandicommercial.ir';
    const isDocumentNavigation =
      ['GET', 'HEAD'].includes(request.method) &&
      (request.headers.get('sec-fetch-dest') === 'document' ||
        (request.headers.get('accept') || '').includes('text/html'));
    const isStaticAsset =
      url.pathname.startsWith('/assets/') ||
      /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|svg|ico|webmanifest|json|txt|woff2?|ttf|eot)$/i.test(url.pathname);

    if (
      isPrimaryDomain &&
      isMobileRequest &&
      isDocumentNavigation &&
      !isLegacyIntegrationRequest &&
      !isStaticAsset &&
      url.pathname !== '/__auth-bridge.html'
    ) {
      const mobileUrl = new URL(url.toString());
      mobileUrl.protocol = 'https:';
      mobileUrl.hostname = 'mobile.darbandicommercial.ir';
      mobileUrl.port = '';
      return new Response(null, {
        status: 302,
        headers: {
          Location: mobileUrl.toString(),
          'Cache-Control': 'private, no-store',
          Vary: 'User-Agent',
          'X-Customs-OS-Mobile-Redirect': '1',
        },
      });
    }

    // The mobile hostname remains a valid standalone mobile app URL on every device.
    // Only inbound phone navigations from the primary hostname are redirected to it.

    if (isLegacyAppOrigin && ['GET', 'HEAD'].includes(request.method) && !isLegacyIntegrationRequest) {
      const canonical = new URL(url.toString());
      canonical.protocol = 'https:';
      canonical.hostname = 'darbandicommercial.ir';
      canonical.port = '';
      if (canonical.pathname === '/') {
        if (legacyHost === 'chat.darbandicommercial.ir') canonical.pathname = '/chat';
        else if (legacyHost === 'reminders.darbandicommercial.ir') canonical.pathname = '/reminders';
      }
      // Old per-area manifests now resolve to the one canonical manifest.
      if (/\.webmanifest$/i.test(canonical.pathname)) canonical.pathname = '/manifest.webmanifest';
      return new Response(null, {
        status: 301,
        headers: {
          Location: canonical.toString(),
          'Cache-Control': 'public, max-age=3600',
          'X-Customs-OS-Canonical-Redirect': '1',
        },
      });
    }

    // Requests saved by older installed PWA versions on the primary host must
    // also resolve to the single manifest, rather than falling through to the SPA shell.
    const legacyManifestPaths = new Set([
      '/chat-app-v3.webmanifest',
      '/chat-app-v4.webmanifest',
      '/chat-manifest.webmanifest',
      '/chat-subdomain.webmanifest',
      '/manifest-chat.webmanifest',
      '/manifest-reminders.webmanifest',
      '/reminders-subdomain.webmanifest',
      '/mobile-subdomain.webmanifest',
    ]);
    const manifestRequestHost = url.hostname.toLowerCase();
    if (
      ['GET', 'HEAD'].includes(request.method) &&
      ['darbandicommercial.ir', 'mobile.darbandicommercial.ir'].includes(manifestRequestHost) &&
      legacyManifestPaths.has(url.pathname)
    ) {
      const canonical = new URL(url.toString());
      canonical.protocol = 'https:';
      // Keep each supported app hostname on its own canonical manifest URL.
      canonical.hostname = manifestRequestHost;
      canonical.port = '';
      canonical.pathname = '/manifest.webmanifest';
      return new Response(null, {
        status: 301,
        headers: {
          Location: canonical.toString(),
          'Cache-Control': 'public, max-age=3600',
          'X-Customs-OS-Canonical-Redirect': '1',
        },
      });
    }

    // Old installed launch URLs open the unified home, not a separate chat PWA.
    const appHost = url.hostname.toLowerCase();
    if (
      ['GET', 'HEAD'].includes(request.method) &&
      ['darbandicommercial.ir', 'mobile.darbandicommercial.ir'].includes(appHost) &&
      url.pathname === '/' &&
      url.searchParams.get('source') === 'pwa'
    ) {
      const canonical = new URL(url.toString());
      canonical.protocol = 'https:';
      canonical.hostname = appHost;
      canonical.port = '';
      canonical.searchParams.delete('source');
      return new Response(null, {
        status: 301,
        headers: {
          Location: canonical.toString(),
          'Cache-Control': 'public, max-age=3600',
          'X-Customs-OS-Canonical-Redirect': '1',
        },
      });
    }

    // Authenticated shipment CRUD is served by D1; never fall through to SPA assets.
    if (url.pathname === '/api/shipments' || url.pathname.startsWith('/api/shipments/')) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        return handleShipmentsApi(request, env.CUSTOMS_AUTH_DB as unknown as ShipmentsD1Database, url, profile);
      } catch {
        return json({ ok: false, error: 'SHIPMENTS_API_UNAVAILABLE' }, 503);
      }
    }

    // Registration orders, capacity reconciliation and external allocations are
    // handled by the organization-scoped D1 API.
    if (url.pathname === '/api/registration-orders' || url.pathname.startsWith('/api/registration-orders/')) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        return handleRegistrationOrdersApi(
          request,
          env.CUSTOMS_AUTH_DB as unknown as RegistrationOrderD1Database,
          url,
          profile,
        );
      } catch {
        return json({ ok: false, error: 'REGISTRATION_ORDERS_API_UNAVAILABLE' }, 503);
      }
    }

    // Customer CRUD uses the same D1 database as authentication and is tenant-scoped.
    if (url.pathname === '/api/clients' || url.pathname.startsWith('/api/clients/')) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        return handleClientsApi(
          request,
          { MIGRATION_DB: env.CUSTOMS_AUTH_DB as unknown as ClientD1Database },
          url,
          profile,
        );
      } catch {
        return json({ ok: false, error: 'CLIENTS_API_UNAVAILABLE' }, 503);
      }
    }

    // Read-only case records and the shared operational selector use authenticated,
    // organization-scoped D1 queries. Mutating case workflows remain disabled in the UI.
    if (
      url.pathname === '/api/case-selector-data' ||
      url.pathname === '/api/cases' ||
      url.pathname.startsWith('/api/cases/')
    ) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        if (url.pathname === '/api/case-selector-data') {
          return handleCaseSelectorApi(request, env.CUSTOMS_AUTH_DB as unknown as CaseSelectorD1Database, profile);
        }
        return handleCasesApi(request, env.CUSTOMS_AUTH_DB as unknown as CasesD1Database, url, profile);
      } catch {
        return json({ ok: false, error: 'CASES_API_UNAVAILABLE' }, 503);
      }
    }

    // File Manager metadata and folder operations are served by D1. Binary uploads
    // and downloads are relayed through Telegram by the Worker, never stored locally.
    if (
      url.pathname === '/api/file-manager' ||
      url.pathname.startsWith('/api/file-manager/') ||
      /^\/api\/files\/[^/]+\/download$/.test(url.pathname)
    ) {
      try {
        const profile = await resolveCloudflareAuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
        const database = env.CUSTOMS_AUTH_DB as unknown as FileManagerD1Database;
        if (url.pathname === '/api/file-manager/archive-status' && request.method === 'GET') {
          return getFileManagerArchiveStatus(database, profile);
        }
        if (url.pathname === '/api/file-manager/uploads') {
          return handleFileManagerUpload(
            request,
            { MIGRATION_DB: database, TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN },
            url,
            profile,
          );
        }
        if (/^\/api\/files\/[^/]+\/download$/.test(url.pathname)) {
          return handleTelegramFileDownload(
            request,
            { MIGRATION_DB: database, TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN },
            url,
            profile,
          );
        }
        return handleFileManagerApi(request, database, url, profile);
      } catch {
        return json({ ok: false, error: 'FILE_MANAGER_API_UNAVAILABLE' }, 503);
      }
    }

    // First-party map URL keeps browser requests on the same path as the app.
    if (url.pathname.startsWith('/api/map/tiles/')) {
      return serveMapTile(request);
    }

    // Public weather/marine data is fetched server-side from Cloudflare so end
    // users' browsers never need direct access to third-party forecast APIs.
    if (url.pathname === '/api/maritime/conditions') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (request.method !== 'GET') return maritimeJson({ error: 'Method not allowed' }, 405);
      return serveMaritimeConditions(request);
    }
    if (url.pathname === '/api/webrtc/ice') {
      if (request.method !== 'GET') {
        return request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : json({ error: 'Method not allowed' }, 405);
      }

      try {
        const activeSession = await resolveCloudflareAuthSession(request, env.CUSTOMS_AUTH_DB);
        if (!activeSession) return json({ error: 'نشست کاربر معتبر نیست.' }, 401);

        const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
          { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
        ];

        let turnAvailable = false;

        if (env.TURN_API_TOKEN_V2 && env.TURN_KEY_ID_V2) {
          const turnResponse = await fetch(
            'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(env.TURN_KEY_ID_V2) + '/credentials/generate-ice-servers',
            {
              method: 'POST',
              headers: {
                Authorization: 'Bearer ' + env.TURN_API_TOKEN_V2,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ ttl: 3600 }),
            },
          );
          if (turnResponse.ok) {
            const turnData = await turnResponse.json() as { iceServers?: Array<{ urls: string | string[]; username?: string; credential?: string }> };
            if (Array.isArray(turnData.iceServers)) {
              iceServers.push(...turnData.iceServers);
              turnAvailable = turnData.iceServers.length > 0;
            }
          } else {
            const detail = await turnResponse.text().catch(() => '');
            console.error('[WebRTC] TURN credential generation failed:', turnResponse.status, detail.slice(0, 500));
          }
        }

        return new Response(JSON.stringify({ iceServers, turn_available: turnAvailable, expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      } catch (error) {
        console.error('[WebRTC] ICE endpoint failed:', error);
        return json({ error: 'سرویس ارتباط صوتی در دسترس نیست.' }, 503);
      }
    }

    const accept = request.headers.get('Accept') || '';

    const isMobileRedirectStaticAsset =
      url.pathname.startsWith('/assets/') ||
      /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|svg|ico|webmanifest|json|txt|woff2?|ttf|eot)$/i.test(url.pathname);
    const isHtmlNavigation =
      request.method === 'GET' &&
      !url.pathname.startsWith('/api/') &&
      !isMobileRedirectStaticAsset &&
      (url.pathname === '/' || url.pathname.startsWith('/chat') || accept.includes('text/html'));
    // Resolve normal custom domains against their incoming host. The dedicated
    // mobile custom domain can be served by a Worker Domain before the static-assets
    // binding has a host-specific asset route, so read its shell/assets from the
    // canonical primary origin while keeping the browser URL on the mobile hostname.
    const assetBase = new URL(request.url);
    if (url.hostname.toLowerCase() === 'mobile.darbandicommercial.ir') {
      assetBase.hostname = 'darbandicommercial.ir';
    }
    const assetRequest = new Request(assetBase, request);
    const htmlAssetUrl = new URL('/__builds/' + encodeURIComponent(BUILD_SIGNATURE) + '/index.html', assetBase);
    let response = isHtmlNavigation
      ? await env.ASSETS.fetch(htmlAssetUrl)
      : await env.ASSETS.fetch(assetRequest);

    // All app areas share one HTML shell. Route labels are owned by React; manifest,
    // Apple touch icon, and theme-color stay canonical and never vary by host/Referer.

    if (
      response.status === 404 &&
      request.method === 'GET' &&
      url.pathname.startsWith('/assets/') &&
      url.hostname !== 'customs.mohsen-darbandi.workers.dev'
    ) {
      const canonical = new URL(request.url);
      canonical.hostname = 'customs.mohsen-darbandi.workers.dev';
      response = await fetch(new Request(canonical, request));
    }

    // Never let the SPA fallback return HTML for a fingerprinted static asset.
    if (request.method === 'GET' && url.pathname.startsWith('/assets/')) {
      const contentType = response.headers.get('content-type') || '';
      const javascriptPath = /\.(?:js|mjs)$/i.test(url.pathname);
      const cssPath = /\.css$/i.test(url.pathname);
      const invalidAsset = !response.ok ||
        /text\/html/i.test(contentType) ||
        (javascriptPath && !/(?:java|ecma)script/i.test(contentType)) ||
        (cssPath && !/text\/css/i.test(contentType));
      if (invalidAsset) {
        return new Response('Static asset not found in the active build.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
    }

    if (request.method === 'GET' && (url.pathname === '/' || accept.includes('text/html') || isHtmlNavigation)) {
      const headers = new Headers(response.headers);
      headers.set('X-Customs-OS-Build', BUILD_SIGNATURE);
      headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      headers.set('Pragma', 'no-cache');
      headers.set('Vary', 'Accept-Encoding');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    const finalHeaders = new Headers(response.headers);
    finalHeaders.set('X-Customs-OS-Build', BUILD_SIGNATURE);

    // Fingerprinted Vite assets are immutable and should be reused by the browser
    // for a year. The HTML shell above stays no-store so deployments are discovered
    // safely; authenticated /api responses are handled earlier and never enter this
    // static-asset cache policy.
    if (request.method === 'GET' && url.pathname.startsWith('/assets/')) {
      finalHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (
      request.method === 'GET' &&
      isStaticAsset &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/auth/') &&
      !url.pathname.startsWith('/rest/') &&
      !url.pathname.startsWith('/storage/') &&
      !url.pathname.startsWith('/realtime/')
    ) {
      finalHeaders.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: finalHeaders });
  },
};
