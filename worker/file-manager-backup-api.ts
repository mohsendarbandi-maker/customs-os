import type { FileManagerD1Database, FileManagerApiProfile } from './file-manager-api';
import { resolveFileManagerArchiveDestination } from './file-manager-upload-api';

interface BackupEnvironment {
  MIGRATION_DB: FileManagerD1Database;
  TELEGRAM_BOT_TOKEN?: string;
  D1_BACKUP_ENCRYPTION_KEY?: string;
}
interface SchemaRow { type: string; name: string; tbl_name: string; sql: string | null; }
const MAX_TELEGRAM_BYTES = 20 * 1024 * 1024;
const MAGIC = new TextEncoder().encode('COSD1BK1');
const BATCH = 150;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const quote = (name: string) => {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error('INVALID_TABLE_NAME');
  return '"' + name + '"';
};
const toBase64 = (bytes: Uint8Array) => {
  let value = '';
  for (let i = 0; i < bytes.length; i += 0x6000) value += String.fromCharCode(...bytes.subarray(i, i + 0x6000));
  return btoa(value);
};
const replacer = (_key: string, value: unknown) => {
  if (value instanceof ArrayBuffer) return { __cos_binary_base64: toBase64(new Uint8Array(value)) };
  if (ArrayBuffer.isView(value)) {
    const v = value as ArrayBufferView;
    return { __cos_binary_base64: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  }
  return value;
};
const sha256 = async (bytes: Uint8Array) => {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
};
async function snapshot(db: FileManagerD1Database) {
  const schemaResult = await db.prepare(
    "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL " +
    "AND type IN ('table','index','trigger','view') AND name NOT LIKE 'sqlite_%' " +
    "AND name NOT LIKE '_cf_%' ORDER BY type,name",
  ).all<SchemaRow>();
  const schema = schemaResult.results.filter(row =>
    row.name !== 'd1_migrations' &&
    !/^customs_os_file_manager_search_(config|content|data|docsize|idx)$/.test(row.name) &&
    !(row.type === 'table' && /^CREATE VIRTUAL TABLE/i.test(row.sql || '')),
  );
  const tables: Record<string, unknown[]> = Object.create(null) as Record<string, unknown[]>;
  let rowCount = 0;
  for (const row of schema) {
    if (row.type !== 'table') continue;
    const rows: unknown[] = [];
    let offset = 0;
    let hasMore = true;
    while (hasMore) {
      const result = await db.prepare('SELECT * FROM ' + quote(row.name) + ' LIMIT ? OFFSET ?')
        .bind(BATCH, offset).all<Record<string, unknown>>();
      rows.push(...result.results);
      rowCount += result.results.length;
      hasMore = result.results.length === BATCH;
      if (hasMore) offset += BATCH;
    }
    tables[row.name] = rows;
  }
  return {
    format: 'customs-os-d1-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    schema,
    tables,
    rowCount,
    binaryFiles: 'Stored in Telegram separately; this backup contains D1 schema and rows.',
    managedMetadataExcluded: ['d1_migrations'],
  };
}
export interface EncryptedD1BackupArtifact {
  bytes: Uint8Array;
  createdAt: string;
  rowCount: number;
  sha256: string;
}

export async function createEncryptedD1Backup(
  db: FileManagerD1Database,
  secret: string,
  organizationId: string,
): Promise<EncryptedD1BackupArtifact> {
  if (secret.trim().length < 32 || !organizationId) throw new Error('D1_BACKUP_NOT_CONFIGURED');
  const data = await snapshot(db);
  const bytes = await encrypt(data, secret, organizationId);
  return {
    bytes,
    createdAt: String(data.createdAt),
    rowCount: Number(data.rowCount),
    sha256: await sha256(bytes),
  };
}

async function encrypt(payload: unknown, secret: string, organizationId: string) {
  if (typeof CompressionStream === 'undefined') throw new Error('GZIP_UNAVAILABLE');
  const plain = new TextEncoder().encode(JSON.stringify(payload, replacer));
  const compressed = new Uint8Array(await new Response(
    new Blob([plain]).stream().pipeThrough(new CompressionStream('gzip')),
  ).arrayBuffer());
  const material = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode('customs-os-d1-backup-v1|' + organizationId + '|' + secret));
  const key = await crypto.subtle.importKey('raw', material, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: MAGIC }, key, compressed,
  ));
  const result = new Uint8Array(MAGIC.length + iv.length + encrypted.length);
  result.set(MAGIC); result.set(iv, MAGIC.length); result.set(encrypted, MAGIC.length + iv.length);
  return result;
}
export async function handleFileManagerDatabaseBackup(
  request: Request, env: BackupEnvironment, url: URL, profile: FileManagerApiProfile,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405);
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') return fail('ORIGIN_FORBIDDEN', 403);
  if (!profile.is_active || !profile.organization_id || !['owner','admin'].includes(profile.role)) return fail('D1_BACKUP_FORBIDDEN', 403);
  const token = env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const secret = env.D1_BACKUP_ENCRYPTION_KEY?.trim() || '';
  if (!token || secret.length < 32) return fail('D1_BACKUP_NOT_CONFIGURED', 503);
  try {
    const destination = await resolveFileManagerArchiveDestination(env.MIGRATION_DB, profile.organization_id);
    if (!destination) return fail('FILE_ARCHIVE_NOT_CONFIGURED_OR_AMBIGUOUS', 409);
    const backup = await createEncryptedD1Backup(env.MIGRATION_DB, secret, profile.organization_id);
    if (backup.bytes.byteLength > MAX_TELEGRAM_BYTES) return fail('D1_BACKUP_TOO_LARGE', 413);
    const createdAt = backup.createdAt;
    const fileName = 'CustomsOS-D1-' + createdAt.replace(/[:.]/g, '-') + '.cosdb';
    const form = new FormData();
    form.set('chat_id', destination.chatId);
    form.set('caption', 'Customs OS encrypted D1 backup | ' + createdAt + ' | rows: ' + backup.rowCount);
    form.set('document', new Blob([backup.bytes], { type: 'application/octet-stream' }), fileName);
    const response = await fetcher('https://api.telegram.org/bot' + token + '/sendDocument', { method: 'POST', body: form });
    const body = await response.json().catch(() => null) as {
      ok?: boolean; result?: { message_id?: number; document?: { file_id?: string } };
    } | null;
    const messageId = body?.result?.message_id;
    if (!response.ok || body?.ok !== true || !messageId) return fail('D1_BACKUP_TELEGRAM_UPLOAD_FAILED', 502);
    return json({
      ok: true,
      backup: {
        fileName, sizeBytes: backup.bytes.byteLength, sha256: backup.sha256,
        telegramMessageId: String(messageId), createdAt, rowCount: backup.rowCount,
        encrypted: true, binaryStorage: 'telegram',
      },
    }, 201);
  } catch (error) {
    console.error('[CUSTOMS_OS_D1_BACKUP_FAILED]', error instanceof Error ? error.message : String(error));
    return fail('D1_BACKUP_CREATION_FAILED', 503);
  }
}
