import { describe, expect, it } from 'vitest';
import { handleFileManagerDatabaseBackup } from './file-manager-backup-api';
import type { FileManagerD1Database, FileManagerD1Statement, FileManagerApiProfile } from './file-manager-api';

class FakeStatement implements FileManagerD1Statement {
  values: unknown[] = [];
  constructor(private sql: string, private db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    if (this.sql.includes('eligible_records')) return this.db.destination as T;
    return null;
  }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    if (this.sql.includes('sqlite_master')) return { results: this.db.schema as T[] };
    if (this.sql.startsWith('SELECT * FROM "clients"')) {
      return { results: (Number(this.values[1] || 0) === 0 ? [{ id: 'c1', name: 'test' }] : []) as T[] };
    }
    throw new Error('Unexpected SQL ' + this.sql);
  }
  async run() { return { meta: { changes: 0 } }; }
}
class FakeD1 implements FileManagerD1Database {
  destination = { eligible_records: 4, distinct_chat_ids: 1, distinct_connection_ids: 1, chat_id: '-1001234567890', connection_id: '11111111-1111-4111-8111-111111111111' };
  schema = [
    { type: 'table', name: 'clients', tbl_name: 'clients', sql: 'CREATE TABLE clients (id TEXT)' },
    { type: 'table', name: 'd1_migrations', tbl_name: 'd1_migrations', sql: 'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)' },
    { type: 'index', name: 'idx_clients', tbl_name: 'clients', sql: 'CREATE INDEX idx_clients ON clients(id)' },
  ];
  prepare(sql: string) { return new FakeStatement(sql, this); }
  async batch() { return []; }
}
const profile: FileManagerApiProfile = { id: 'owner', organization_id: 'org', role: 'owner', is_active: true };
describe('D1 backup Telegram', () => {
  it('uploads encrypted D1 snapshot and returns a Telegram message receipt', async () => {
    const response = await handleFileManagerDatabaseBackup(
      new Request('https://app.test/api/file-manager/uploads/db-backup', { method: 'POST', headers: { origin: 'https://app.test' } }),
      { MIGRATION_DB: new FakeD1(), TELEGRAM_BOT_TOKEN: 'token', D1_BACKUP_ENCRYPTION_KEY: 'x'.repeat(40) },
      new URL('https://app.test/api/file-manager/uploads/db-backup'), profile,
      async (_input, init) => {
        const form = init?.body as FormData;
        expect(form.get('chat_id')).toBe('-1001234567890');
        const file = form.get('document') as File;
        expect(file.name.endsWith('.cosdb')).toBe(true);
        const bytes = new Uint8Array(await file.arrayBuffer());
        expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe('COSD1BK1');
        return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), { status: 200 });
      },
    );
    const body = await response.json() as { ok: boolean; backup?: { encrypted: boolean; telegramMessageId: string; sha256: string } };
    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.backup?.encrypted).toBe(true);
    expect(body.backup?.telegramMessageId).toBe('99');
    expect(body.backup?.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
  it('refuses backup for non-admin sessions', async () => {
    const response = await handleFileManagerDatabaseBackup(
      new Request('https://app.test/api/file-manager/uploads/db-backup', { method: 'POST' }),
      { MIGRATION_DB: new FakeD1(), TELEGRAM_BOT_TOKEN: 'token', D1_BACKUP_ENCRYPTION_KEY: 'x'.repeat(40) },
      new URL('https://app.test/api/file-manager/uploads/db-backup'),
      { ...profile, role: 'broker' }, async () => { throw new Error('must not send'); },
    );
    expect(response.status).toBe(403);
  });
});
