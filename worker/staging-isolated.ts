import { handleCustomsDeclarationWorkflowApi } from './customs-declaration-workflow-api';
import { handleDeclarationExitApi } from './declaration-exit-api';
import { handleCustomsDeclarationsApi } from './customs-declarations-api';
import { handleShipmentCustomsDataApi } from './shipment-customs-data-api';

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface D1Database {
  prepare(sql: string): D1Statement;
  batch(statements: D1Statement[]): Promise<Array<{ meta?: { changes?: number } }>>;
}
interface ServiceBinding {
  fetch(request: Request): Promise<Response>;
}
interface StaticAssets {
  fetch(request: Request): Promise<Response>;
}
interface AuthProfile {
  id: string;
  organization_id: string;
  role: string;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  is_active: boolean;
}
interface Env {
  MIGRATION_DB: D1Database;
  ASSETS: StaticAssets;
  LEGACY_STAGING: ServiceBinding;
  MIGRATION_ENVIRONMENT?: string;
  PRODUCTION_DATA_IMPORTED?: string;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'same-origin',
  },
});
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) &&
    request.headers.get('sec-fetch-site') !== 'cross-site';
};

async function authenticatedProfile(request: Request, env: Env): Promise<AuthProfile | null> {
  const url = new URL(request.url);
  const sessionUrl = new URL(url);
  sessionUrl.pathname = '/api/auth/session';
  sessionUrl.search = '';
  sessionUrl.hash = '';

  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('content-type');
  const sessionRequest = new Request(sessionUrl, { method: 'GET', headers });
  let response: Response;
  try {
    response = await env.LEGACY_STAGING.fetch(sessionRequest);
  } catch {
    return null;
  }
  if (!response.ok) return null;
  try {
    const payload = await response.json() as {
      authenticated?: boolean;
      profile?: Partial<AuthProfile>;
    };
    const profile = payload.profile;
    if (
      payload.authenticated !== true ||
      !profile?.id ||
      !profile.organization_id ||
      !['owner', 'admin'].includes(profile.role || '') ||
      !(profile.is_active === true || profile.is_active === 1)
    ) return null;
    return {
      id: profile.id,
      organization_id: profile.organization_id,
      role: profile.role!,
      client_id: profile.client_id ?? null,
      full_name: profile.full_name || '',
      phone: profile.phone ?? null,
      is_active: true,
    };
  } catch {
    return null;
  }
}

async function handleNewD1Routes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const profile = await authenticatedProfile(request, env);
  if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);

  if (
    url.pathname === '/api/customs-declaration-workflows' ||
    url.pathname.startsWith('/api/customs-declaration-workflows/')
  ) {
    return handleCustomsDeclarationWorkflowApi(request, env.MIGRATION_DB, url, profile);
  }
  if (url.pathname.startsWith('/api/declarations/') && url.pathname.includes('/exit')) {
    return handleDeclarationExitApi(request, env.MIGRATION_DB, url, profile);
  }
  if (
    url.pathname === '/api/declarations' ||
    /^\/api\/declarations\/[^/]+$/.test(url.pathname)
  ) {
    return handleCustomsDeclarationsApi(request, env.MIGRATION_DB, url, profile);
  }
  if (url.pathname.startsWith('/api/shipments/') && url.pathname.endsWith('/customs-data')) {
    return handleShipmentCustomsDataApi(request, env.MIGRATION_DB, url, profile);
  }
  return null;
}

export async function handleIsolatedStagingRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === '/health' && request.method === 'GET') {
    return json({
      ok: true,
      service: 'customs-os-migration-staging-isolated',
      environment: env.MIGRATION_ENVIRONMENT || 'staging',
      productionDataImported: env.PRODUCTION_DATA_IMPORTED === 'true',
      workerIsolation: 'workers.dev-only',
      legacyServiceBinding: 'customs-os-migration-staging',
    });
  }

  if (url.pathname === '/health/db' && request.method === 'GET') {
    try {
      const row = await env.MIGRATION_DB.prepare(
        'SELECT COUNT(*) AS count FROM profiles',
      ).first<{ count: number }>();
      return json({ ok: true, database: 'customs-os-migration-staging', profiles: Number(row?.count || 0) });
    } catch {
      return json({ ok: false, error: 'D1_UNAVAILABLE' }, 503);
    }
  }

  // Existing auth, File Manager, Telegram, PDF Studio, reminders, chat and
  // other already-migrated routes stay on the existing backend service. The
  // isolated Worker exposes only the new D1 declaration/operations APIs.
  if (url.pathname.startsWith('/api/auth/')) return env.LEGACY_STAGING.fetch(request);

  const isNewD1Route =
    url.pathname === '/api/customs-declaration-workflows' ||
    url.pathname.startsWith('/api/customs-declaration-workflows/') ||
    (url.pathname.startsWith('/api/declarations/') && url.pathname.includes('/exit')) ||
    url.pathname === '/api/declarations' ||
    /^\/api\/declarations\/[^/]+$/.test(url.pathname) ||
    (url.pathname.startsWith('/api/shipments/') && url.pathname.endsWith('/customs-data'));

  if (isNewD1Route) {
    if (!sameOrigin(request, url)) return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
    try {
      const response = await handleNewD1Routes(request, env, url);
      if (response) return response;
    } catch {
      return json({ ok: false, error: 'ISOLATED_D1_ROUTE_FAILED' }, 503);
    }
  }

  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/functions/') ||
    url.pathname.startsWith('/migration/') ||
    url.pathname === '/migration'
  ) {
    return env.LEGACY_STAGING.fetch(request);
  }

  return env.ASSETS.fetch(request);
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleIsolatedStagingRequest(request, env);
  },
};
