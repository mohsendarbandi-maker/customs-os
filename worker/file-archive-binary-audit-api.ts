export interface FileAuditStatement {
  bind(...values: unknown[]): FileAuditStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface FileAuditDatabase { prepare(sql: string): FileAuditStatement; }
export interface FileArchiveBinaryAuditEnvironment {
  MIGRATION_DB: FileAuditDatabase;
  TELEGRAM_BOT_TOKEN?: string;
  MIGRATION_ENVIRONMENT?: string;
}

type FileRow = {
  id: string;
  size_bytes: number | null;
  storage_path: string | null;
  file_asset_id: string | null;
  metadata: string | null;
  external_message_id: string | null;
};
type TelegramGetFileResponse = { ok?: boolean; result?: { file_size?: number; file_path?: string } };
type AuditStatus =
  | 'verified' | 'downloaded_metadata_mismatch'
  | 'source_supabase_reference_unverified' | 'external_reference_unverified'
  | 'telegram_message_reference_only' | 'asset_reference_only'
  | 'metadata_only_no_binary_locator' | 'telegram_file_id_missing'
  | 'telegram_lookup_failed' | 'telegram_file_unavailable'
  | 'telegram_size_unavailable' | 'telegram_download_failed'
  | 'per_file_limit_exceeded' | 'run_budget_exceeded';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_RUN_BYTES = 64 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 12_000;
const RUN_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});
const fail = (error: string, status: number) => json({ ok: false, error, stored: false, contentExposed: false }, status);
const sameOrigin = (request: Request, url: URL) =>
  request.headers.get('origin') === url.origin && request.headers.get('sec-fetch-site') !== 'cross-site';
const pathClass = (path: string | null): string => {
  const value = String(path || '').trim().toLowerCase();
  if (value.startsWith('telegram://')) return 'telegram';
  if (value.startsWith('supabase://')) return 'supabase_storage';
  if (/^https?:\/\//.test(value)) return 'external_http';
  return value ? 'other' : 'missing';
};
const safeTelegramFilePath = (value: string) =>
  value.split('/').every((part) => Boolean(part) && part !== '.' && part !== '..' && /^[A-Za-z0-9._-]+$/.test(part));
const parseMetadata = (value: string | null): Record<string, unknown> => {
  if (!value || value.length > 256_000) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
};
const telegramIdFrom = (metadata: Record<string, unknown>) => {
  const value = metadata.telegramFileId;
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return null;
  }
  return value;
};
const fetchWithTimeout = async (input: RequestInfo | URL, init: RequestInit): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try { return await fetch(input, { ...init, signal: controller.signal, redirect: 'error' }); }
  finally { clearTimeout(timer); }
};

const writeAuditResult = async (
  db: FileAuditDatabase,
  result: {
    runId: string; fileId: string; pathType: string; sourceBackend: string; status: AuditStatus;
    sourceSize: number | null; telegramSize: number | null; downloadedBytes: number | null;
    sha256: string | null; retrievable: boolean; sizeMatches: boolean | null; errorCode: string | null;
  },
) => {
  await db.prepare(
    'INSERT INTO file_manager_binary_verification ' +
    '(run_id,file_manager_file_id,path_type,source_backend,status,source_size_bytes,telegram_size_bytes,' +
    'downloaded_bytes,sha256,retrievable,size_matches,error_code,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ' +
    'ON CONFLICT(run_id,file_manager_file_id) DO UPDATE SET path_type=excluded.path_type,' +
    'source_backend=excluded.source_backend,status=excluded.status,source_size_bytes=excluded.source_size_bytes,' +
    'telegram_size_bytes=excluded.telegram_size_bytes,downloaded_bytes=excluded.downloaded_bytes,' +
    'sha256=excluded.sha256,retrievable=excluded.retrievable,size_matches=excluded.size_matches,' +
    'error_code=excluded.error_code,checked_at=excluded.checked_at',
  ).bind(
    result.runId, result.fileId, result.pathType, result.sourceBackend, result.status,
    result.sourceSize, result.telegramSize, result.downloadedBytes, result.sha256,
    result.retrievable ? 1 : 0, result.sizeMatches === null ? null : result.sizeMatches ? 1 : 0,
    result.errorCode, new Date().toISOString(),
  ).run();
};

const classifyWithoutTelegram = async (
  db: FileAuditDatabase, runId: string, row: FileRow, metadata: Record<string, unknown>, pathType: string,
) => {
  const hasMessageId = Boolean(row.external_message_id || metadata.telegramMessageId);
  let status: AuditStatus, sourceBackend: string;
  if (pathType === 'supabase_storage') {
    status = 'source_supabase_reference_unverified'; sourceBackend = 'supabase_storage';
  } else if (pathType === 'external_http') {
    status = 'external_reference_unverified'; sourceBackend = 'external_http';
  } else if (hasMessageId) {
    status = 'telegram_message_reference_only'; sourceBackend = 'telegram_message_only';
  } else if (row.file_asset_id) {
    status = 'asset_reference_only'; sourceBackend = 'asset_reference_only';
  } else if (pathType === 'telegram') {
    status = 'telegram_file_id_missing'; sourceBackend = 'telegram';
  } else {
    status = 'metadata_only_no_binary_locator'; sourceBackend = 'metadata_only';
  }
  await writeAuditResult(db, {
    runId, fileId: row.id, pathType, sourceBackend, status,
    sourceSize: Number.isSafeInteger(row.size_bytes) ? row.size_bytes : null,
    telegramSize: null, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null, errorCode: null,
  });
  return {
    fileId: row.id, pathType, sourceBackend, status,
    sourceSizeBytes: Number.isSafeInteger(row.size_bytes) ? row.size_bytes : null,
    downloadedBytes: null, sha256: null, retrievable: false, stored: false, contentExposed: false,
  };
};

export const handleFileArchiveBinaryAudit = async (
  request: Request,
  env: FileArchiveBinaryAuditEnvironment,
  url: URL,
  organizationId: string,
): Promise<Response> => {
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405);
  if (env.MIGRATION_ENVIRONMENT !== 'staging') return fail('STAGING_ONLY', 404);
  if (!RUN_ID_PATTERN.test(organizationId)) return fail('INVALID_ORGANIZATION', 400);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (!env.TELEGRAM_BOT_TOKEN) return fail('TELEGRAM_NOT_CONFIGURED', 503);

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 2048) return fail('REQUEST_TOO_LARGE', 413);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('INVALID_REQUEST', 400);
    body = parsed as Record<string, unknown>;
  } catch { return fail('INVALID_REQUEST', 400); }

  const runId = String(body.runId || '');
  const offset = Number(body.offset);
  if (!RUN_ID_PATTERN.test(runId) || !Number.isSafeInteger(offset) || offset < 0 || offset > 10_000) {
    return fail('INVALID_RUN_OR_OFFSET', 400);
  }

  try {
    const now = new Date().toISOString();
    await env.MIGRATION_DB.prepare(
      'INSERT OR IGNORE INTO file_manager_binary_audit_runs ' +
      '(run_id,organization_id,max_bytes,reserved_bytes,created_at,updated_at) VALUES (?,?,?,?,?,?)',
    ).bind(runId, organizationId, MAX_RUN_BYTES, 0, now, now).run();

    const run = await env.MIGRATION_DB.prepare(
      'SELECT organization_id,max_bytes,reserved_bytes FROM file_manager_binary_audit_runs WHERE run_id=? LIMIT 1',
    ).bind(runId).first<{ organization_id: string; max_bytes: number; reserved_bytes: number }>();
    if (!run || run.organization_id !== organizationId) return fail('AUDIT_RUN_NOT_FOUND', 404);

    const row = await env.MIGRATION_DB.prepare(
      'SELECT id,size_bytes,storage_path,file_asset_id,metadata,external_message_id ' +
      'FROM file_manager_files WHERE organization_id=? ORDER BY id ASC LIMIT 1 OFFSET ?',
    ).bind(run.organization_id, offset).first<FileRow>();
    if (!row) return json({ ok: true, done: true, offset, runId, stored: false, contentExposed: false });

    const prior = await env.MIGRATION_DB.prepare(
      'SELECT status,downloaded_bytes,sha256,retrievable,size_matches FROM file_manager_binary_verification ' +
      'WHERE run_id=? AND file_manager_file_id=? LIMIT 1',
    ).bind(runId, row.id).first<{
      status: string; downloaded_bytes: number | null; sha256: string | null;
      retrievable: number; size_matches: number | null;
    }>();
    if (prior) return json({
      ok: true, runId, offset, fileId: row.id, pathType: pathClass(row.storage_path),
      status: prior.status, downloadedBytes: prior.downloaded_bytes, sha256: prior.sha256,
      retrievable: Boolean(prior.retrievable),
      sizeMatches: prior.size_matches === null ? null : Boolean(prior.size_matches),
      alreadyVerified: true, stored: false, contentExposed: false,
    });

    const metadata = parseMetadata(row.metadata);
    const filePathType = pathClass(row.storage_path);
    const telegramFileId = telegramIdFrom(metadata);
    if (!telegramFileId) {
      const result = await classifyWithoutTelegram(env.MIGRATION_DB, runId, row, metadata, filePathType);
      return json({ ok: true, runId, offset, ...result });
    }

    const sourceSize = Number.isSafeInteger(row.size_bytes) && Number(row.size_bytes) > 0 ? Number(row.size_bytes) : null;
    let lookupResponse: Response;
    try {
      lookupResponse = await fetchWithTimeout('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/getFile', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: new URLSearchParams({ file_id: telegramFileId }),
        cache: 'no-store',
      });
    } catch {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_lookup_failed',
        sourceSize, telegramSize: null, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_LOOKUP_UNAVAILABLE',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_lookup_failed', retrievable: false, stored: false, contentExposed: false });
    }
    if (!lookupResponse.ok) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_lookup_failed',
        sourceSize, telegramSize: null, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_LOOKUP_HTTP_' + lookupResponse.status,
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_lookup_failed', retrievable: false, stored: false, contentExposed: false });
    }

    let lookup: TelegramGetFileResponse;
    try { lookup = await lookupResponse.json() as TelegramGetFileResponse; }
    catch { return fail('TELEGRAM_LOOKUP_INVALID_JSON', 502); }
    const filePath = typeof lookup.result?.file_path === 'string' ? lookup.result.file_path : '';
    const telegramSize = Number.isSafeInteger(lookup.result?.file_size) ? Number(lookup.result?.file_size) : null;
    if (!lookup.ok || !safeTelegramFilePath(filePath)) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_file_unavailable',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_FILE_PATH_UNAVAILABLE',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_file_unavailable', retrievable: false, stored: false, contentExposed: false });
    }

    const expectedSize = telegramSize ?? sourceSize;
    if (!expectedSize || expectedSize <= 0) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_size_unavailable',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_SIZE_UNAVAILABLE',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_size_unavailable', retrievable: false, stored: false, contentExposed: false });
    }
    if (expectedSize > MAX_FILE_BYTES) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'per_file_limit_exceeded',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'PER_FILE_LIMIT_EXCEEDED',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'per_file_limit_exceeded', maxFileBytes: MAX_FILE_BYTES, retrievable: false, stored: false, contentExposed: false });
    }

    const reserved = await env.MIGRATION_DB.prepare(
      'UPDATE file_manager_binary_audit_runs SET reserved_bytes=reserved_bytes+?,updated_at=? ' +
      'WHERE run_id=? AND organization_id=? AND reserved_bytes+?<=max_bytes',
    ).bind(expectedSize, new Date().toISOString(), runId, run.organization_id, expectedSize).run();
    if (!reserved.meta?.changes) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'run_budget_exceeded',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'RUN_BYTE_BUDGET_EXCEEDED',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'run_budget_exceeded', maxRunBytes: run.max_bytes, retrievable: false, stored: false, contentExposed: false });
    }

    const encodedPath = filePath.split('/').map((part) => encodeURIComponent(part)).join('/');
    let downloadResponse: Response;
    try {
      downloadResponse = await fetchWithTimeout('https://api.telegram.org/file/bot' + env.TELEGRAM_BOT_TOKEN + '/' + encodedPath, {
        method: 'GET', cache: 'no-store',
      });
    } catch {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_download_failed',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_DOWNLOAD_UNAVAILABLE',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_download_failed', retrievable: false, stored: false, contentExposed: false });
    }
    if (!downloadResponse.ok || !downloadResponse.body) {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_download_failed',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'TELEGRAM_DOWNLOAD_HTTP_' + downloadResponse.status,
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_download_failed', retrievable: false, stored: false, contentExposed: false });
    }

    const headerSize = Number(downloadResponse.headers.get('content-length') || 0);
    if (headerSize > MAX_FILE_BYTES) {
      await downloadResponse.body.cancel().catch(() => undefined);
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'per_file_limit_exceeded',
        sourceSize, telegramSize, downloadedBytes: null, sha256: null, retrievable: false, sizeMatches: null,
        errorCode: 'PER_FILE_LIMIT_EXCEEDED',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'per_file_limit_exceeded', maxFileBytes: MAX_FILE_BYTES, retrievable: false, stored: false, contentExposed: false });
    }

    const reader = downloadResponse.body.getReader();
    const chunks: Uint8Array[] = [];
    let downloadedBytes = 0;
    let streamFinished = false;
    try {
      while (!streamFinished) {
        const part = await reader.read();
        if (part.done) {
          streamFinished = true;
          break;
        }
        if (!part.value) continue;
        downloadedBytes += part.value.byteLength;
        if (downloadedBytes > MAX_FILE_BYTES || downloadedBytes > expectedSize) {
          await reader.cancel().catch(() => undefined);
          throw new Error('DOWNLOAD_SIZE_LIMIT_EXCEEDED');
        }
        chunks.push(part.value);
      }
    } catch {
      await writeAuditResult(env.MIGRATION_DB, {
        runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status: 'telegram_download_failed',
        sourceSize, telegramSize, downloadedBytes, sha256: null, retrievable: false, sizeMatches: false,
        errorCode: 'TELEGRAM_DOWNLOAD_STREAM_FAILED',
      });
      return json({ ok: true, runId, offset, fileId: row.id, pathType: filePathType,
        status: 'telegram_download_failed', downloadedBytes, retrievable: false, stored: false, contentExposed: false });
    } finally { reader.releaseLock(); }

    const bytes = new Uint8Array(downloadedBytes);
    let cursor = 0;
    for (const chunk of chunks) { bytes.set(chunk, cursor); cursor += chunk.byteLength; }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const sizeMatches = (sourceSize === null || downloadedBytes === sourceSize) &&
      (telegramSize === null || downloadedBytes === telegramSize);
    const status: AuditStatus = sizeMatches ? 'verified' : 'downloaded_metadata_mismatch';
    await writeAuditResult(env.MIGRATION_DB, {
      runId, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram', status,
      sourceSize, telegramSize, downloadedBytes, sha256, retrievable: true, sizeMatches, errorCode: null,
    });
    return json({
      ok: true, runId, offset, fileId: row.id, pathType: filePathType, sourceBackend: 'telegram',
      status, sourceSizeBytes: sourceSize, telegramSizeBytes: telegramSize, downloadedBytes,
      sha256, retrievable: true, sizeMatches, stored: false, contentExposed: false,
    });
  } catch {
    return fail('AUDIT_FAILED', 503);
  }
};

export const handleFileArchiveBinaryAuditSummary = async (db: FileAuditDatabase, runId: string): Promise<Response> => {
  if (!RUN_ID_PATTERN.test(runId)) return fail('INVALID_RUN_ID', 400);
  try {
    const run = await db.prepare(
      'SELECT run_id,max_bytes,reserved_bytes,created_at,updated_at FROM file_manager_binary_audit_runs WHERE run_id=? LIMIT 1',
    ).bind(runId).first<{ run_id: string; max_bytes: number; reserved_bytes: number; created_at: string; updated_at: string }>();
    if (!run) return fail('AUDIT_RUN_NOT_FOUND', 404);
    const groups = await db.prepare(
      "SELECT path_type,source_backend,status,COUNT(*) AS total," +
      "SUM(COALESCE(downloaded_bytes,0)) AS bytes_downloaded," +
      "SUM(CASE WHEN retrievable=1 THEN 1 ELSE 0 END) AS retrievable," +
      "SUM(CASE WHEN status='verified' THEN 1 ELSE 0 END) AS verified " +
      'FROM file_manager_binary_verification WHERE run_id=? ' +
      'GROUP BY path_type,source_backend,status ORDER BY path_type,source_backend,status',
    ).bind(runId).all<Record<string, unknown>>();
    return json({
      ok: true, run, groups: groups.results,
      note: 'Verified means the complete Telegram response body was read in memory and SHA-256 computed; no file bytes are stored in D1 or R2.',
      contentExposed: false,
    });
  } catch { return fail('AUDIT_SUMMARY_UNAVAILABLE', 503); }
};
