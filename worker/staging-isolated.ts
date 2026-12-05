import { handleCustomsDeclarationWorkflowApi } from './customs-declaration-workflow-api';
import { handleDeclarationExitApi } from './declaration-exit-api';
import { handleCustomsDeclarationsApi } from './customs-declarations-api';
import { handleShipmentCustomsDataApi } from './shipment-customs-data-api';
import { createEncryptedD1Backup } from './file-manager-backup-api';
import { handleChatApi } from './chat-api';
import { handleMessengerApi, handleMessengerWebhook } from './messenger-api';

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
  D1_BACKUP_ENCRYPTION_KEY?: string;
  MESSENGER_CREDENTIALS_ENCRYPTION_KEY?: string;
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
      !['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'].includes(profile.role || '') ||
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

function isChatApiRoute(pathname: string): boolean {
  return pathname === '/api/chat/users' ||
    pathname === '/api/chat/conversations' ||
    pathname === '/api/chat/conversations/' ||
    pathname.startsWith('/api/chat/conversations/') ||
    pathname.startsWith('/api/chat/messages/');
}

async function handleNewD1Routes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const profile = await authenticatedProfile(request, env);
  if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);

  const messenger = await handleMessengerApi(request, env.MIGRATION_DB, url, profile, env);
  if (messenger) return messenger;

  if (isChatApiRoute(url.pathname)) {
    return handleChatApi(request, env.MIGRATION_DB, url, profile);
  }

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

const MAX_TELEGRAM_BACKUP_BYTES = 20 * 1024 * 1024;

async function handleTelegramDatabaseBackup(
  request: Request,
  env: Env,
  url: URL,
  profile: AuthProfile,
): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  if (!sameOrigin(request, url)) return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
  if (!['owner', 'admin'].includes(profile.role)) return json({ ok: false, error: 'D1_BACKUP_FORBIDDEN' }, 403);
  const secret = env.D1_BACKUP_ENCRYPTION_KEY?.trim() || '';
  if (secret.length < 32) return json({ ok: false, error: 'D1_BACKUP_NOT_CONFIGURED' }, 503);

  try {
    const roots = await env.MIGRATION_DB.prepare(
      "SELECT id FROM file_manager_folders WHERE organization_id=? AND folder_type='root' " +
      'AND parent_id IS NULL AND client_id IS NULL AND shipment_id IS NULL ORDER BY created_at,id LIMIT 2',
    ).bind(profile.organization_id).all<{ id: string }>();
    if (roots.results.length !== 1) {
      return json({ ok: false, error: 'D1_BACKUP_DESTINATION_FOLDER_INVALID' }, 409);
    }

    const backup = await createEncryptedD1Backup(env.MIGRATION_DB, secret, profile.organization_id);
    if (backup.bytes.byteLength > MAX_TELEGRAM_BACKUP_BYTES) {
      return json({ ok: false, error: 'D1_BACKUP_TOO_LARGE' }, 413);
    }

    const fileName = 'CustomsOS-D1-' + backup.createdAt.replace(/[:.]/g, '-') + '.cosdb';
    const target = new URL(request.url);
    target.pathname = '/api/file-manager/uploads';
    target.search = '';
    target.searchParams.set('folder_id', roots.results[0].id);
    target.searchParams.set('document_type', 'database_backup');
    target.searchParams.set('document_name', fileName);
    target.searchParams.set('tags', JSON.stringify(['database-backup', 'encrypted', 'd1']));
    target.searchParams.set('operation_sections', '[]');

    const headers = new Headers(request.headers);
    headers.delete('content-length');
    headers.set('content-type', 'application/octet-stream');
    headers.set('x-file-name', encodeURIComponent(fileName));
    headers.set('x-file-size', String(backup.bytes.byteLength));
    headers.set(
      'idempotency-key',
      request.headers.get('idempotency-key')?.trim() || ('d1-backup-' + backup.sha256),
    );

    const upload = await env.LEGACY_STAGING.fetch(new Request(target, {
      method: 'POST',
      headers,
      body: backup.bytes,
    }));
    const result = await upload.json().catch(() => null) as {
      ok?: boolean;
      error?: string;
      fileAssetId?: string;
      externalMessageId?: string;
      sizeBytes?: number;
      uploadJobId?: string;
    } | null;
    if (!upload.ok || result?.ok !== true || !result.fileAssetId || !result.externalMessageId) {
      return json({
        ok: false,
        error: result?.error || 'D1_BACKUP_TELEGRAM_UPLOAD_FAILED',
      }, upload.ok ? 502 : upload.status);
    }

    return json({
      ok: true,
      backup: {
        fileName,
        sizeBytes: backup.bytes.byteLength,
        sha256: backup.sha256,
        telegramMessageId: result.externalMessageId,
        fileAssetId: result.fileAssetId,
        uploadJobId: result.uploadJobId || null,
        createdAt: backup.createdAt,
        rowCount: backup.rowCount,
        encrypted: true,
        binaryStorage: 'telegram',
      },
    }, 201);
  } catch {
    return json({ ok: false, error: 'D1_BACKUP_CREATION_FAILED' }, 503);
  }
}

export async function handleIsolatedStagingRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  const messengerWebhook = await handleMessengerWebhook(request, env.MIGRATION_DB, url, env);
  if (messengerWebhook) return messengerWebhook;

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


  if (url.pathname === '/api/file-manager/uploads/db-backup') {
    if (!sameOrigin(request, url)) return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
    const profile = await authenticatedProfile(request, env);
    if (!profile) return json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    return handleTelegramDatabaseBackup(request, env, url, profile);
  }

  // Existing auth, File Manager, Telegram, PDF Studio, reminders, chat and
  // other already-migrated routes stay on the existing backend service. The
  // isolated Worker exposes only the new D1 declaration/operations APIs.
  if (url.pathname.startsWith('/api/auth/')) return env.LEGACY_STAGING.fetch(request);

  const isNewD1Route =
    url.pathname.startsWith('/api/messenger/') ||
    isChatApiRoute(url.pathname) ||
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
