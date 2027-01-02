import { handleChatV2Api, type ChatV2Database } from './chat-api-v2';
import { handleAuthApi, resolveD1AuthProfile } from './auth-api';
import { handleWebRtcIceD1Api } from './webrtc-ice-api';
import { brokerEnrollmentPage, handleBrokerEnrollmentApi } from './broker-enrollment-api';
import { handleShipmentsApi } from './shipments-api';
import { handleReportSyncApi } from './report-sync-api';
import { handlePreDeclarationApi } from './pre-declaration-api';
import { handleDeclarationRegistrationApi } from './declaration-registration-api';
import { handlePdfRecognitionApi } from './pdf-recognition-api';
import { handleRemindersApi } from './reminders-api';
import { handleMaritimeReadApi } from './maritime-read-api';
import { handleSyncVesselAisV2 } from './sync-vessel-ais-api';
import { handleVesselMultiSourceLookup } from './vessel-multi-source-api';
import { handleClientsApi } from './clients-api';
import { handleCustomsOfficesApi } from './customs-offices-api';
import { handleClientDocumentsApi } from './client-documents-api';
import { handleCaseSelectorApi } from './case-selector-api';
import { handleCasesApi } from './cases-api';
import { handleRegistrationOrdersApi } from './registration-orders-api';
import { handleCustomsDeclarationWorkflowApi } from './customs-declaration-workflow-api';
import { handleDeclarationExitApi } from './declaration-exit-api';
import { handleFileManagerApi } from './file-manager-api';
import { getFileManagerArchiveStatus, handleFileManagerUpload } from './file-manager-upload-api';
import { handleTelegramFileDownload } from './telegram-files-api';
import { handleMessengerWorkerApi, handleMessengerWorkerWebhook, processMessengerWorkerScheduled } from './messenger-worker-gateway';
import type { MessengerWorkerEnv } from './messenger-worker-secrets';
import { handleShipmentReportsApi } from './shipment-reports-api';
import { handleAiApi } from './ai-api';

export interface Env {
  ASSETS: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
  CUSTOMS_AUTH_DB?: ChatV2Database;
  TURN_API_TOKEN_V2?: string;
  TURN_KEY_ID_V2?: string;
  OPEN_WATERS_API_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  BALE_BOT_TOKEN?: string;
  BALE_WEBHOOK_SECRET?: string;
  MESSENGER_PORT_ENABLED?: string;
  CRON_MESSENGER_OUTBOX_ENABLED?: string;
  CRON_MESSENGER_DAILY_REPORT_ENABLED?: string;
  CRON_MESSENGER_SHIPMENT_REPORT_ENABLED?: string;
  CRON_MESSENGER_ARCHIVE_ENABLED?: string;
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  AI_DEFAULT_PROVIDER?: string;
  AI_DEFAULT_MODEL?: string;
  AI_GROK_MODEL?: string;
  AI_OPENAI_MODEL?: string;
  AI_GEMINI_MODEL?: string;
  XAI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
  [key: string]: unknown;
}

const BUILD_SIGNATURE = '20261205-d1-operational-modules-v1';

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

    if (url.pathname === '/broker-enrollment') {
      if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
      return brokerEnrollmentPage();
    }

    // D1 challenge-based admin authentication. All production sessions are owned
    // by this Worker and its HttpOnly cookie; no external auth proxy is used.
    if (['/api/auth/challenge', '/api/auth/login', '/api/auth/session', '/api/auth/logout'].includes(url.pathname)) {
      if (!env.CUSTOMS_AUTH_DB) return json({ error: 'AUTH_NOT_CONFIGURED' }, 503);
      try {
        const authResponse = await handleAuthApi(request, env.CUSTOMS_AUTH_DB, url);
        if (authResponse) return authResponse;
      } catch (error) {
        console.error('[Cloudflare Auth] request failed:', error instanceof Error ? error.message : String(error));
        return json({ error: 'AUTH_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/auth/broker-enrollment' || url.pathname === '/api/auth/broker-enrollment/complete') {
      if (!env.CUSTOMS_AUTH_DB) return json({ error: 'AUTH_NOT_CONFIGURED' }, 503);
      try {
        const actor = url.pathname.endsWith('/complete')
          ? null
          : await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        const enrollmentResponse = await handleBrokerEnrollmentApi(
          request,
          env.CUSTOMS_AUTH_DB,
          url,
          actor,
        );
        if (enrollmentResponse) return enrollmentResponse;
      } catch (error) {
        console.error('[Broker enrollment] request failed:', error instanceof Error ? error.message : String(error));
        return json({ error: 'BROKER_ENROLLMENT_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/pre-declaration' || url.pathname.startsWith('/api/pre-declaration/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'PRE_DECLARATION_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handlePreDeclarationApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Pre-declaration D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'PRE_DECLARATION_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/pdf-recognition' || url.pathname.startsWith('/api/pdf-recognition/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'PDF_RECOGNITION_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile || !profile.is_active) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handlePdfRecognitionApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[PDF recognition D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'PDF_RECOGNITION_API_UNAVAILABLE' }, 503);
      }
    }

    // Shipment-document extraction uses the authenticated D1 session and in-memory AI processing.
    // The original upload remains in the existing File Manager / Telegram archive flow.
    if (url.pathname === '/api/ai') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ error: 'AI_AUTH_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile || !profile.is_active) return json({ error: 'UNAUTHORIZED' }, 401);
        return await handleAiApi(request, env);
      } catch (error) {
        console.error('[Cloudflare AI] request failed:', error instanceof Error ? error.message : String(error));
        return json({ error: 'AI_API_UNAVAILABLE' }, 503);
      }
    }

    // Read-only, organization-scoped snapshot for the separate report app.
    // The report origin is explicitly allow-listed by this endpoint; the session remains
    // an existing HttpOnly first-party cookie and no credential is exposed to JavaScript.
    if (url.pathname === '/api/report-sync/snapshot') {
      if (request.method === 'OPTIONS') {
        return await handleReportSyncApi(request, env.CUSTOMS_AUTH_DB || null, url);
      }
      if (!env.CUSTOMS_AUTH_DB) {
        return await handleReportSyncApi(request, null, url, null);
      }
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        return await handleReportSyncApi(request, env.CUSTOMS_AUTH_DB, url, profile || null);
      } catch (error) {
        console.error('[Report sync D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return await handleReportSyncApi(request, null, url, null);
      }
    }

    // Operational modules use the same HttpOnly D1 session as login.
    // The browser's synthetic compatibility token is never forwarded upstream.
    if (url.pathname === '/api/shipment-reports' || url.pathname.startsWith('/api/shipment-reports/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'SHIPMENT_REPORTS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleShipmentReportsApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Shipment reports D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'SHIPMENT_REPORTS_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/shipments' || url.pathname.startsWith('/api/shipments/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'SHIPMENTS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleShipmentsApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Shipments D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'SHIPMENTS_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/declaration-registration' || url.pathname.startsWith('/api/declaration-registration/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'DECLARATION_REGISTRATION_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleDeclarationRegistrationApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Declaration registration D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'DECLARATION_REGISTRATION_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/customs-declaration-workflows/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CUSTOMS_WORKFLOW_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleCustomsDeclarationWorkflowApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Customs declaration workflow D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CUSTOMS_WORKFLOW_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/declarations/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'DECLARATION_EXIT_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleDeclarationExitApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Declaration exit D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'DECLARATION_EXIT_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/registration-orders' || url.pathname.startsWith('/api/registration-orders/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'REGISTRATION_ORDERS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleRegistrationOrdersApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Registration orders D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'REGISTRATION_ORDERS_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/cases' || url.pathname.startsWith('/api/cases/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CASES_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleCasesApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Cases D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CASES_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/case-selector-data') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CASE_SELECTOR_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleCaseSelectorApi(request, env.CUSTOMS_AUTH_DB, profile);
      } catch (error) {
        console.error('[Case selector D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CASE_SELECTOR_API_UNAVAILABLE' }, 503);
      }
    }

    // Owner company documents are read and archived from the same D1 registry as File Manager.
    if (/^\/api\/clients\/[^/]+\/documents(?:\/[^/]+\/archive)?$/.test(url.pathname)) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CLIENT_DOCUMENTS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleClientDocumentsApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Client documents D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CLIENT_DOCUMENTS_API_UNAVAILABLE' }, 503);
      }
    }

    // Company owners (clients) are served from the same production D1 database as shipments.
    if (url.pathname === '/api/clients' || url.pathname.startsWith('/api/clients/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CLIENTS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleClientsApi(request, { MIGRATION_DB: env.CUSTOMS_AUTH_DB }, url, profile);
      } catch (error) {
        console.error('[Clients D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CLIENTS_API_UNAVAILABLE' }, 503);
      }
    }

    // Customs offices are shared reference data served directly from the native D1 registry.
    if (url.pathname === '/api/customs-offices' || url.pathname.startsWith('/api/customs-offices/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CUSTOMS_OFFICES_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleCustomsOfficesApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Customs offices D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CUSTOMS_OFFICES_API_UNAVAILABLE' }, 503);
      }
    }

    // File Manager metadata uses D1 and binary files stay in the Telegram archive.
    // No external database or object-storage proxy is available from this Worker.
    if (url.pathname === '/api/file-manager' || url.pathname.startsWith('/api/file-manager/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'FILE_MANAGER_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        if (url.pathname === '/api/file-manager/archive-status' && request.method === 'GET') {
          return await getFileManagerArchiveStatus(env.CUSTOMS_AUTH_DB, profile, { ...env, MIGRATION_DB: env.CUSTOMS_AUTH_DB });
        }
        if (url.pathname === '/api/file-manager/uploads' && request.method === 'POST') {
          return await handleFileManagerUpload(
            request,
            { ...env, MIGRATION_DB: env.CUSTOMS_AUTH_DB },
            url,
            profile,
          );
        }
        return await handleFileManagerApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[File Manager D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'FILE_MANAGER_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/files/') && url.pathname.endsWith('/download')) {
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'FILE_MANAGER_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleTelegramFileDownload(
          request,
          { ...env, MIGRATION_DB: env.CUSTOMS_AUTH_DB },
          url,
          profile,
        );
      } catch (error) {
        console.error('[File Manager download] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'FILE_DOWNLOAD_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/reminders' || url.pathname.startsWith('/api/reminders/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'REMINDERS_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleRemindersApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Reminders D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'REMINDERS_API_UNAVAILABLE' }, 503);
      }
    }

    // Native D1 chat API. It authenticates through the D1 HttpOnly session cookie.
    if (url.pathname === '/api/chat/v2' || url.pathname.startsWith('/api/chat/v2/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'CHAT_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleChatV2Api(request, env.CUSTOMS_AUTH_DB, url, profile, env);
      } catch (error) {
        console.error('[Chat D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'CHAT_API_UNAVAILABLE' }, 503);
      }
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

    // Chat and Reminders remain aliases of the unified app; all aliases resolve
    // to the same authenticated app and same-origin Cloudflare Worker APIs.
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

    if (url.pathname === '/api/maritime/bootstrap' || url.pathname === '/api/maritime/vessels' || url.pathname.startsWith('/api/maritime/vessels/') || url.pathname === '/api/maritime/shipments' || url.pathname === '/api/maritime/tracking-events' || url.pathname === '/api/maritime/shipping-lines' || url.pathname.startsWith('/api/maritime/shipping-lines/') || url.pathname === '/api/maritime/contacts' || url.pathname.startsWith('/api/maritime/contacts/')) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'MARITIME_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        return await handleMaritimeReadApi(request, env.CUSTOMS_AUTH_DB, url, profile);
      } catch (error) {
        console.error('[Maritime D1 API] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'MARITIME_API_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname === '/api/maritime/ais/sync') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (request.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
      const origin = request.headers.get('origin');
      if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
      }
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'MARITIME_D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        if (!['owner', 'admin', 'broker'].includes(profile.role)) return json({ ok: false, error: 'FORBIDDEN' }, 403);
        return await handleSyncVesselAisV2(request, env.CUSTOMS_AUTH_DB, env.OPEN_WATERS_API_TOKEN, fetch, profile.organization_id);
      } catch (error) {
        console.error('[Maritime AIS D1 API] sync failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'MARITIME_AIS_UNAVAILABLE' }, 503);
      }
    }
    const legacyD1Function = url.pathname === '/api/edge/sync-vessel-ais-v2'
      || url.pathname === '/functions/v1/sync-vessel-ais-v2'
      || url.pathname === '/api/edge/vessel-multi-source'
      || url.pathname === '/functions/v1/vessel-multi-source';
    if (legacyD1Function) {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
      if (request.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
      const origin = request.headers.get('origin');
      if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
      }
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'D1_NOT_CONFIGURED' }, 503);
      try {
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        if (!['owner', 'admin', 'broker'].includes(profile.role)) return json({ ok: false, error: 'FORBIDDEN' }, 403);
        if (url.pathname.endsWith('/sync-vessel-ais-v2')) {
          return await handleSyncVesselAisV2(request, env.CUSTOMS_AUTH_DB, env.OPEN_WATERS_API_TOKEN, fetch, profile.organization_id);
        }
        return await handleVesselMultiSourceLookup(request);
      } catch (error) {
        console.error('[Legacy D1 Edge Function] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'EDGE_FUNCTION_UNAVAILABLE' }, 503);
      }
    }

    // Retired Supabase-compatible paths are closed permanently. Browser traffic
    // must use the authenticated first-party Cloudflare Worker/D1 APIs above.
    if (/^\/(?:auth|rest|storage|realtime|functions|graphql)\/v1(?:\/|$)/.test(url.pathname)) {
      return json({
        error: 'SERVICE_MOVED',
        message: 'این سرویس منتقل شده است و از Cloudflare Worker و D1 استفاده می‌کند.',
      }, 410);
    }
    if (url.pathname === '/api/webrtc/ice') {
      if (request.method !== 'GET') {
        return request.method === 'OPTIONS' ? new Response(null, { status: 204 }) : json({ error: 'Method not allowed' }, 405);
      }
      if (!env.CUSTOMS_AUTH_DB) return json({ error: 'D1_NOT_CONFIGURED' }, 503);
      try {
        return await handleWebRtcIceD1Api(request, url, env);
      } catch (error) {
        console.error('[WebRTC D1] ICE endpoint failed:', error);
        return json({ error: 'سرویس ارتباط صوتی در دسترس نیست.' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/messenger/') || url.pathname.startsWith('/webhooks/messenger/')) {
      if (env.MESSENGER_PORT_ENABLED !== 'true') {
        return json({ ok: false, error: 'MESSENGER_D1_PORT_DISABLED' }, 503);
      }
      if (!env.CUSTOMS_AUTH_DB) return json({ ok: false, error: 'MESSENGER_D1_NOT_CONFIGURED' }, 503);
      try {
        if (url.pathname.startsWith('/webhooks/messenger/')) {
          const response = await handleMessengerWorkerWebhook(request, env.CUSTOMS_AUTH_DB, url, env);
          return response || json({ ok: false, error: 'WEBHOOK_NOT_FOUND' }, 404);
        }
        if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
        const profile = await resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB);
        if (!profile) return json({ ok: false, error: 'UNAUTHENTICATED' }, 401);
        const response = await handleMessengerWorkerApi(request, env.CUSTOMS_AUTH_DB, url, profile, env);
        return response || json({ ok: false, error: 'MESSENGER_ROUTE_NOT_FOUND' }, 404);
      } catch (error) {
        console.error('[Messenger D1 gateway] request failed:', error instanceof Error ? error.message : String(error));
        return json({ ok: false, error: 'MESSENGER_D1_UNAVAILABLE' }, 503);
      }
    }

    if (url.pathname.startsWith('/api/edge/')) {
      return json({
        error: 'EDGE_FUNCTION_MOVED',
        message: 'این عملیات هنوز به مسیر مستقل Cloudflare منتقل نشده است.',
      }, 410);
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
    // Cloudflare's ASSETS binding matches requests by pathname only; its URL
    // hostname is deliberately irrelevant. Use a neutral origin for the versioned
    // HTML shell and mobile-host assets so custom-domain Host headers cannot affect
    // the asset lookup while the browser remains on its original hostname.
    const assetsOrigin = 'https://assets.local';
    if (url.pathname === '/shipment-report.html' && ['GET', 'HEAD'].includes(request.method)) {
      const reportAsset = await env.ASSETS.fetch(new URL('/shipment-report.html', assetsOrigin));
      const reportHeaders = new Headers(reportAsset.headers);
      reportHeaders.set('Content-Type', 'text/html; charset=utf-8');
      reportHeaders.set('Cache-Control', 'private, no-store');
      return new Response(request.method === 'HEAD' ? null : reportAsset.body, { status: reportAsset.status, statusText: reportAsset.statusText, headers: reportHeaders });
    }
    const isMobileStaticAssetRequest =
      url.hostname.toLowerCase() === 'mobile.darbandicommercial.ir' &&
      isStaticAsset &&
      ['GET', 'HEAD'].includes(request.method);
    const assetRequest = isMobileStaticAssetRequest
      ? new URL(url.pathname + url.search, assetsOrigin)
      : request;
    const htmlAssetUrl = new URL('/__builds/' + encodeURIComponent(BUILD_SIGNATURE) + '/index.html', assetsOrigin);
    let response = isHtmlNavigation
      ? await env.ASSETS.fetch(htmlAssetUrl)
      : await env.ASSETS.fetch(assetRequest);

    // PDF.js runtime assets must never receive the SPA HTML fallback. The PDF.js
    // worker is a module script; force a JavaScript MIME type and fail closed if
    // the asset is absent instead of returning index.html with status 200.
    const isPdfRuntimeAsset = /^\/(?:pdfjs|compat)\/.+\.js$/i.test(url.pathname);
    if (isPdfRuntimeAsset && ['GET', 'HEAD'].includes(request.method)) {
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || /text\/html/i.test(contentType)) {
        return new Response('PDF runtime asset missing from the active build: ' + url.pathname, {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Customs-PDF-Asset': 'missing' },
        });
      }
      const pdfAssetHeaders = new Headers(response.headers);
      pdfAssetHeaders.set('Content-Type', 'text/javascript; charset=utf-8');
      pdfAssetHeaders.set('Cache-Control', 'no-store');
      pdfAssetHeaders.set('X-Content-Type-Options', 'nosniff');
      pdfAssetHeaders.set('X-Customs-PDF-Asset', 'verified');
      response = new Response(request.method === 'HEAD' ? null : response.body, {
        status: response.status, statusText: response.statusText, headers: pdfAssetHeaders,
      });
    }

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
      const fallbackHeaders = new Headers(request.headers);
      fallbackHeaders.delete('host');
      response = await fetch(new Request(canonical.toString(), {
        method: request.method,
        headers: fallbackHeaders,
        redirect: request.redirect,
      }));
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
      // Explicitly bypass Cloudflare's edge cache for the HTML shell. A cache
      // rule can override generic Cache-Control; the CDN-specific directive gives
      // Cloudflare an unambiguous no-store instruction for this dynamic build URL.
      headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      headers.set('CDN-Cache-Control', 'no-store');
      headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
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
  scheduled(controller: { cron: string }, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) {
    if (!env.CUSTOMS_AUTH_DB || env.MESSENGER_PORT_ENABLED !== 'true') return;
    ctx.waitUntil(processMessengerWorkerScheduled(env.CUSTOMS_AUTH_DB, env as Env & MessengerWorkerEnv, controller.cron));
  },
};
