import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  handleFileArchiveBinaryAudit,
  type FileAuditDatabase,
  type FileAuditStatement,
} from './file-archive-binary-audit-api';

type FileRow = {
  id: string;
  size_bytes: number | null;
  storage_path: string | null;
  file_asset_id: string | null;
  metadata: string | null;
  external_message_id: string | null;
};
type AuditRow = Record<string, unknown>;
type RunRow = { organization_id: string; max_bytes: number; reserved_bytes: number };

class FakeStatement implements FileAuditStatement {
  values: unknown[] = [];
  constructor(private readonly db: FakeD1, private readonly sql: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>(): Promise<T | null> { return this.db.first<T>(this.sql, this.values); }
  async all<T>(): Promise<{ results: T[] }> { return this.db.all<T>(this.sql, this.values); }
  async run() { return this.db.run(this.sql, this.values); }
}

class FakeD1 implements FileAuditDatabase {
  files: FileRow[] = [];
  runs = new Map<string, RunRow>();
  audit = new Map<string, AuditRow>();
  queries: string[] = [];
  prepare(sql: string) { this.queries.push(sql); return new FakeStatement(this, sql); }
  first<T>(sql: string, values: unknown[]): T | null {
    if (sql.includes('SELECT organization_id,max_bytes,reserved_bytes')) {
      return (this.runs.get(String(values[0])) as T | undefined) || null;
    }
    if (sql.includes('FROM file_manager_files')) {
      return (this.files[Number(values[1])] as T | undefined) || null;
    }
    if (sql.includes('FROM file_manager_binary_verification')) {
      return (this.audit.get(String(values[0]) + ':' + String(values[1])) as T | undefined) || null;
    }
    return null;
  }
  all<T>(): { results: T[] } { return { results: [] }; }
  run(sql: string, values: unknown[]) {
    if (sql.includes('INSERT OR IGNORE INTO file_manager_binary_audit_runs')) {
      const [runId, organizationId, maxBytes] = values as [string,string,number];
      if (!this.runs.has(runId)) this.runs.set(runId, { organization_id: organizationId, max_bytes: maxBytes, reserved_bytes: 0 });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('UPDATE file_manager_binary_audit_runs SET reserved_bytes')) {
      const [bytes, _updatedAt, runId] = values as [number,string,string];
      const row = this.runs.get(runId);
      if (!row || row.reserved_bytes + bytes > row.max_bytes) return { meta: { changes: 0 } };
      row.reserved_bytes += bytes;
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT INTO file_manager_binary_verification')) {
      const [runId, fileId, pathType, sourceBackend, status, sourceSize, telegramSize, downloadedBytes, sha256, retrievable, sizeMatches, errorCode, checkedAt] = values;
      this.audit.set(String(runId) + ':' + String(fileId), {
        run_id:runId,file_manager_file_id:fileId,path_type:pathType,source_backend:sourceBackend,status,
        source_size_bytes:sourceSize,telegram_size_bytes:telegramSize,downloaded_bytes:downloadedBytes,
        sha256,retrievable,size_matches:sizeMatches,error_code:errorCode,checked_at:checkedAt,
      });
      return { meta: { changes: 1 } };
    }
    return { meta: { changes: 1 } };
  }
}

const runId = 'c0ffee00-0000-4000-8000-000000000001';
const organizationId = 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd';
const fileRow = (overrides: Partial<FileRow> = {}): FileRow => ({
  id: '00000000-0000-4000-8000-000000000001',
  size_bytes: 4,
  storage_path: 'telegram://chat/123',
  file_asset_id: null,
  metadata: JSON.stringify({ telegramFileId: 'telegram-file-id', telegramMessageId: '123' }),
  external_message_id: '123',
  ...overrides,
});
const stagingUrl = new URL('https://staging.example/api/admin/migration/telegram-audit');
const makeRequest = (body: Record<string, unknown>, token = 'audit-test-token', origin = stagingUrl.origin) =>
  new Request(stagingUrl, {
    method: 'POST',
    headers: {
      origin,
      'sec-fetch-site': 'same-origin',
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
const env = (db: FakeD1) => ({
  MIGRATION_DB: db,
  TELEGRAM_BOT_TOKEN: 'telegram-test-token',
  MIGRATION_ENVIRONMENT: 'staging',
});

afterEach(() => vi.unstubAllGlobals());

describe('bounded Cloudflare file archive binary audit', () => {
  it('reads the complete Telegram binary in memory and records only its SHA-256 and size evidence', async () => {
    const db = new FakeD1();
    db.files = [fileRow()];
    const bytes = new Uint8Array([0x50, 0x44, 0x46, 0x2d]);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/getFile')) {
        return new Response(JSON.stringify({ ok: true, result: { file_path: 'documents/file.pdf', file_size: 4 } }));
      }
      return new Response(bytes, { headers: { 'content-length': '4' } });
    });
    vi.stubGlobal('fetch', fetcher);
    const response = await handleFileArchiveBinaryAudit(makeRequest({ runId, offset: 0 }), env(db), stagingUrl, organizationId);
    const result = await response.json() as Record<string, unknown>;
    const stored = db.audit.get(runId + ':' + db.files[0].id);
    expect(response.status).toBe(200);
    expect(result).toMatchObject({
      ok:true,status:'verified',retrievable:true,sizeMatches:true,
      downloadedBytes:4,stored:false,contentExposed:false,
    });
    expect(result.sha256).toBe('3d1b6199963505ff97ab37c279296a57b5d1e34d74ff2f33100386efb390c18e');
    expect(stored).toMatchObject({ status:'verified',retrievable:1,downloaded_bytes:4 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(stored)).not.toContain('telegram-test-token');
    expect(JSON.stringify(stored)).not.toContain('PDF-');
  });

  it('records a Supabase Storage path as unverified, without claiming the binary is lost or fetching an arbitrary URL', async () => {
    const db = new FakeD1();
    db.files = [fileRow({ storage_path:'supabase://customs_documents/old.pdf', metadata:'{}', external_message_id:null })];
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const response = await handleFileArchiveBinaryAudit(makeRequest({ runId, offset:0 }), env(db), stagingUrl, organizationId);
    const result = await response.json() as Record<string, unknown>;
    expect(result).toMatchObject({ ok:true,status:'source_supabase_reference_unverified',retrievable:false });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not make a Telegram file ID up from a message ID alone', async () => {
    const db = new FakeD1();
    db.files = [fileRow({ metadata:JSON.stringify({telegramMessageId:'123'}), storage_path:'telegram://chat/123' })];
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const response = await handleFileArchiveBinaryAudit(makeRequest({ runId, offset:0 }), env(db), stagingUrl, organizationId);
    expect(await response.json()).toMatchObject({ ok:true,status:'telegram_message_reference_only',retrievable:false });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('refuses non-Staging and cross-origin audit calls before reading D1', async () => {
    const db = new FakeD1();
    db.files = [fileRow()];
    const nonStaging = await handleFileArchiveBinaryAudit(
      makeRequest({runId,offset:0}), { ...env(db), MIGRATION_ENVIRONMENT:'production' }, stagingUrl, organizationId,
    );
    const badOrigin = await handleFileArchiveBinaryAudit(
      makeRequest({runId,offset:0},'unused','https://attacker.example'), env(db), stagingUrl, organizationId,
    );
    expect(nonStaging.status).toBe(404);
    expect(badOrigin.status).toBe(403);
    expect(db.queries).toHaveLength(0);
  });

  it('marks files above the read cap without downloading or persisting their bytes', async () => {
    const db = new FakeD1();
    db.files = [fileRow({ size_bytes: 9 * 1024 * 1024 })];
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      ok:true,result:{file_path:'documents/large.pdf',file_size:9*1024*1024},
    })));
    vi.stubGlobal('fetch', fetcher);
    const response = await handleFileArchiveBinaryAudit(makeRequest({runId,offset:0}), env(db), stagingUrl, organizationId);
    expect(await response.json()).toMatchObject({ok:true,status:'per_file_limit_exceeded',retrievable:false});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('stops at the per-run byte budget and reports the file as not checked', async () => {
    const db = new FakeD1();
    db.files = [fileRow()];
    db.runs.set(runId, {
      organization_id:'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd',
      max_bytes:64*1024*1024,
      reserved_bytes:64*1024*1024,
    });
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      ok:true,result:{file_path:'documents/file.pdf',file_size:4},
    })));
    vi.stubGlobal('fetch', fetcher);
    const response = await handleFileArchiveBinaryAudit(makeRequest({runId,offset:0}), env(db), stagingUrl, organizationId);
    expect(await response.json()).toMatchObject({ok:true,status:'run_budget_exceeded',retrievable:false});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('returns no file record when the requested offset is past the end', async () => {
    const db = new FakeD1();
    db.files = [];
    const response = await handleFileArchiveBinaryAudit(makeRequest({runId,offset:0}), env(db), stagingUrl, organizationId);
    expect(await response.json()).toMatchObject({ok:true,done:true,stored:false,contentExposed:false});
  });
});
