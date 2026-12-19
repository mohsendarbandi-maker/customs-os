import { describe, expect, it } from 'vitest';
import { handleFileManagerApi, type FileManagerD1Database, type FileManagerD1Statement } from './file-manager-api';

type Folder = {
  id: string; parent_id: string | null; folder_key: string; folder_type: string;
  display_name: string; client_id: string | null; shipment_id: string | null;
  customs_office_id: string | null; is_system: number | boolean; created_at: string;
  organization_id: string; relative_path: string | null;
};
type FileRow = {
  id: string; folder_id: string; shipment_id: string | null; client_id: string | null;
  file_asset_id: string | null; original_name: string; mime_type: string; size_bytes: number;
  external_message_id: string | null; document_type: string; tags: string | string[] | null;
  metadata: string | Record<string, unknown> | null; shipment_document_id: string | null;
  customs_document_id: string | null; storage_path: string | null;
  operation_sections: string | string[] | null; is_archived: number | boolean;
  created_at: string; organization_id: string; relative_path: string | null;
};
class FakeStatement implements FileManagerD1Statement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>(): Promise<T | null> { return this.db.first<T>(this.sql, this.values); }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> { return this.db.all<T>(this.sql, this.values); }
  async run(): Promise<{ meta?: { changes?: number } }> { return this.db.run(); }
}
class FakeD1 implements FileManagerD1Database {
  file: FileRow | null = null;
  folders: Folder[] = [];
  queries: Array<{ sql: string; values: unknown[] }> = [];
  batches: Array<Array<{ sql: string; values: unknown[] }>> = [];
  searchResults: Array<Record<string, unknown>> = [];
  prepare(sql: string) { return new FakeStatement(sql, this); }
  async first<T>(sql: string, values: unknown[]): Promise<T | null> {
    this.queries.push({ sql, values });
    if (sql.includes('FROM file_manager_files WHERE id=?')) {
      return this.file && this.file.id === values[0] && this.file.organization_id === values[1] ? this.file as T : null;
    }
    if (sql.includes('FROM file_manager_folders WHERE id=?')) {
      const row = this.folders.find((item) => item.id === values[0] && item.organization_id === values[1]);
      return row ? row as T : null;
    }
    throw new Error('Unexpected query: ' + sql);
  }
  async all<T>(sql: string, values: unknown[]): Promise<{ results: T[] }> {
    this.queries.push({ sql, values });
    if (sql.includes('customs_os_file_manager_search MATCH ?')) {
      const entityType = sql.includes("SELECT 'file' AS entity_type") ? 'file' : 'folder';
      return { results: this.searchResults.filter((item) => item.entity_type === entityType) as T[] };
    }
    return { results: [] };
  }
  async run(): Promise<{ meta?: { changes?: number } }> { return { meta: { changes: 1 } }; }
  async batch(statements: FileManagerD1Statement[]): Promise<unknown[]> {
    this.batches.push(statements.map((statement) => {
      const prepared = statement as FakeStatement;
      return { sql: prepared.sql, values: prepared.values };
    }));
    return [{ meta: { changes: 1 } }];
  }
}
const owner = { id: 'user-a', organization_id: 'org-a', role: 'owner', is_active: true };
const storedFile: FileRow = {
  id: 'file-a', folder_id: 'folder-old', shipment_id: 'shipment-a', client_id: 'client-a',
  file_asset_id: 'asset-a', original_name: 'bill-of-lading.pdf', mime_type: 'application/pdf',
  size_bytes: 1024, external_message_id: 'telegram-message-a', document_type: 'bill_of_lading',
  tags: '[]', metadata: '{}', shipment_document_id: 'shipment-document-a',
  customs_document_id: 'customs-document-a', storage_path: 'telegram://archive-a/message-a',
  operation_sections: '[]', is_archived: 0, created_at: '2026-11-23T00:00:00.000Z',
  organization_id: 'org-a', relative_path: 'owner-a/shipment-a/bill-of-lading.pdf',
};
const folder = (id: string, shipmentId = 'shipment-a', clientId = 'client-a'): Folder => ({
  id, parent_id: 'parent-a', folder_key: 'custom:' + id, folder_type: 'custom',
  display_name: id, client_id: clientId, shipment_id: shipmentId, customs_office_id: null,
  is_system: 0, created_at: '2026-11-23T00:00:00.000Z', organization_id: 'org-a',
  relative_path: 'owner-a/' + id,
});
const makeRequest = (body: unknown, origin = 'https://staging.example') => new Request(
  'https://staging.example/api/file-manager/files/file-a/move',
  { method: 'POST', headers: { origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify(body) },
);

describe('Cloudflare D1 File Manager API', () => {
  it('moves a file through /files/:id/move and synchronizes linked documents', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    db.folders = [folder('folder-target')];
    const url = new URL('https://staging.example/api/file-manager/files/file-a/move');
    const response = await handleFileManagerApi(makeRequest({ folder_id: 'folder-target' }), db, url, owner);
    const body = await response.json() as { ok: boolean; file?: { folder_id: string } };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.file?.folder_id).toBe('folder-target');
    expect(db.batches).toHaveLength(1);
    const sql = db.batches[0].map((item) => item.sql);
    expect(sql.some((s) => s.includes('UPDATE file_manager_files SET folder_id=?'))).toBe(true);
    expect(sql.some((s) => s.includes('UPDATE shipment_documents SET folder_id=?'))).toBe(true);
    expect(sql.some((s) => s.includes('UPDATE customs_documents SET folder_id=?'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO customs_os_audit_events'))).toBe(true);
  });

  it('blocks moving across shipment or client scopes', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    db.folders = [folder('foreign-folder', 'shipment-b', 'client-a')];
    const url = new URL('https://staging.example/api/file-manager/files/file-a/move');
    const response = await handleFileManagerApi(makeRequest({ folder_id: 'foreign-folder' }), db, url, owner);
    const body = await response.json() as { error: string };
    expect(response.status).toBe(409);
    expect(body.error).toBe('FILE_MANAGER_SCOPE_MISMATCH');
    expect(db.batches).toHaveLength(0);
  });

  it('does not expose another organization file', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, organization_id: 'org-b' };
    db.folders = [folder('folder-target')];
    const url = new URL('https://staging.example/api/file-manager/files/file-a/move');
    const response = await handleFileManagerApi(makeRequest({ folder_id: 'folder-target' }), db, url, owner);
    const body = await response.json() as { error: string };
    expect(response.status).toBe(404);
    expect(body.error).toBe('FILE_NOT_FOUND');
    expect(db.batches).toHaveLength(0);
    expect(db.queries[0].values).toEqual(['file-a', 'org-a']);
  });

  it('rejects cross-origin writes before querying D1', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    db.folders = [folder('folder-target')];
    const url = new URL('https://staging.example/api/file-manager/files/file-a/move');
    const response = await handleFileManagerApi(makeRequest({ folder_id: 'folder-target' }, 'https://attacker.example'), db, url, owner);
    expect(response.status).toBe(403);
    expect(db.queries).toHaveLength(0);
    expect(db.batches).toHaveLength(0);
  });

  it('denies client role from moving files', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    db.folders = [folder('folder-target')];
    const url = new URL('https://staging.example/api/file-manager/files/file-a/move');
    const response = await handleFileManagerApi(
      makeRequest({ folder_id: 'folder-target' }),
      db,
      url,
      { ...owner, role: 'client' },
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(403);
    expect(body.error).toBe('FILE_MOVE_FORBIDDEN');
    expect(db.queries).toHaveLength(0);
    expect(db.batches).toHaveLength(0);
  });

  it('searches the FTS5 index with tenant scope and Persian/Arabic digit normalization', async () => {
    const db = new FakeD1();
    db.searchResults = [{
      entity_type: 'file',
      entity_id: 'file-a',
      title: 'بارنامه 123.pdf',
      details: 'bill_of_lading',
      folder_id: 'folder-a',
      shipment_id: 'shipment-a',
      client_id: 'client-a',
      rank: -1.25,
    }];
    const url = new URL('https://staging.example/api/file-manager/search?q=بارنامه%20١٢٣');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'GET', headers: { 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { items: Array<{ entity_id: string; title: string }>; total: number };
    expect(response.status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.items[0]).toEqual(expect.objectContaining({ entity_id: 'file-a', title: 'بارنامه 123.pdf' }));
    expect(db.queries).toHaveLength(2);
    expect(db.queries.every((query) => query.sql.includes('customs_os_file_manager_search MATCH ?'))).toBe(true);
    expect(db.queries.every((query) => query.values[1] === 'org-a')).toBe(true);
    expect(db.queries[0].values[0]).toBe('"بارنامه"* AND "123"*');
  });

  it('rejects too-short search queries before touching D1', async () => {
    const db = new FakeD1();
    const url = new URL('https://staging.example/api/file-manager/search?q=a');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'GET', headers: { 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe('SEARCH_QUERY_TOO_SHORT');
    expect(db.queries).toHaveLength(0);
  });

  it('limits client search results to folders and files belonging to that client', async () => {
    const db = new FakeD1();
    const url = new URL('https://staging.example/api/file-manager/search?q=بارنامه');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'GET', headers: { 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      { ...owner, role: 'client', client_id: 'client-a' },
    );
    expect(response.status).toBe(200);
    expect(db.queries).toHaveLength(2);
    expect(db.queries.every((query) => query.sql.includes("scope.folder_type='root' OR scope.client_id=?") ||
      query.sql.includes("d.folder_type='root' OR d.client_id=?"))).toBe(true);
    expect(db.queries.every((query) => query.values[2] === 'client-a' && query.values[3] === 'client-a')).toBe(true);
  });

  it('stores customs document page associations without overwriting shipment registration or other contexts', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, metadata: { source: 'telegram', telegramFileId: 'tg-file-a', pageSelections: { 'declaration-workflow': [{ pageNumber: 8, label: 'اظهارنامه', rotation: 0, order: 0 }], 'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }] } } };
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const pageSelection = [
      { pageNumber: 3, label: 'بارنامه', rotation: 90, order: 0 },
      { pageNumber: 1, label: 'صفحه اول', rotation: 0, order: 1 },
    ];
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({ page_selection_context: 'customs-document-manager', page_selection: pageSelection }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; file?: FileRow };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.file?.metadata).toEqual({
      source: 'telegram',
      telegramFileId: 'tg-file-a',
      documentType: 'bill_of_lading',
      customsOperationSections: [],
      pageSelections: {
        'declaration-workflow': [{ pageNumber: 8, label: 'اظهارنامه', rotation: 0, order: 0 }],
        'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }],
        'customs-document-manager': pageSelection,
      },
    });
    expect(body.file?.file_asset_id).toBe('asset-a');
    expect(body.file?.storage_path).toBe('telegram://archive-a/message-a');
    expect(db.batches).toHaveLength(1);
    expect(db.batches[0][0].sql).toContain('UPDATE file_manager_files SET document_type=?,tags=?,metadata=?,operation_sections=?');
    expect(db.batches[0][0].sql).not.toContain('DELETE FROM');
    expect(JSON.parse(String(db.batches[0][0].values[2])).pageSelections['customs-document-manager']).toEqual(pageSelection);
    expect(db.batches[0][1].sql).toContain('INSERT INTO customs_os_audit_events');
  });

  it('stores client document page associations without overwriting shipment or customs document contexts', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, metadata: { source: 'telegram', telegramFileId: 'tg-file-a', pageSelections: {
      'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }],
      'customs-document-manager': [{ pageNumber: 4, label: 'اظهارنامه', rotation: 90, order: 0 }],
    } } };
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const pageSelection = [{ pageNumber: 5, label: 'کاتالوگ شرکت', rotation: 0, order: 0 }];
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({ page_selection_context: 'client-documents', page_selection: pageSelection }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; file?: FileRow };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.file?.metadata).toEqual({
      source: 'telegram',
      telegramFileId: 'tg-file-a',
      documentType: 'bill_of_lading',
      customsOperationSections: [],
      pageSelections: {
        'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }],
        'customs-document-manager': [{ pageNumber: 4, label: 'اظهارنامه', rotation: 90, order: 0 }],
        'client-documents': pageSelection,
      },
    });
    expect(body.file?.file_asset_id).toBe('asset-a');
    expect(body.file?.storage_path).toBe('telegram://archive-a/message-a');
    expect(db.batches).toHaveLength(1);
    expect(JSON.parse(String(db.batches[0][0].values[2])).pageSelections['client-documents']).toEqual(pageSelection);
    expect(db.batches[0][1].sql).toContain('INSERT INTO customs_os_audit_events');
  });

  it('stores generic File Manager page associations without overwriting section-specific contexts', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, metadata: { source: 'telegram', telegramFileId: 'tg-file-a', pageSelections: {
      'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }],
      'customs-document-manager': [{ pageNumber: 4, label: 'اظهارنامه', rotation: 90, order: 0 }],
      'client-documents': [{ pageNumber: 5, label: 'کاتالوگ شرکت', rotation: 0, order: 0 }],
    } } };
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const pageSelection = [{ pageNumber: 7, label: 'صفحه مشخصات', rotation: 180, order: 0 }];
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({ page_selection_context: 'file-manager', page_selection: pageSelection }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; file?: FileRow };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    const pageSelections = (body.file?.metadata as Record<string, unknown>).pageSelections as Record<string, unknown>;
    expect(pageSelections).toEqual({
      'shipment-registration': [{ pageNumber: 2, label: 'ثبت اولیه', rotation: 0, order: 0 }],
      'customs-document-manager': [{ pageNumber: 4, label: 'اظهارنامه', rotation: 90, order: 0 }],
      'client-documents': [{ pageNumber: 5, label: 'کاتالوگ شرکت', rotation: 0, order: 0 }],
      'file-manager': pageSelection,
    });
    expect(body.file?.file_asset_id).toBe('asset-a');
    expect(body.file?.storage_path).toBe('telegram://archive-a/message-a');
    expect(db.batches).toHaveLength(1);
    expect(JSON.parse(String(db.batches[0][0].values[2])).pageSelections['file-manager']).toEqual(pageSelection);
    expect(db.batches[0][1].sql).toContain('INSERT INTO customs_os_audit_events');
  });

  it('rejects invalid page-selection metadata without writing to D1', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({
          page_selection_context: 'shipment-registration',
          page_selection: [{ pageNumber: 1, label: 'صفحه', rotation: 45, order: 0 }],
        }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe('INVALID_PDF_PAGE_SELECTION');
    expect(db.batches).toHaveLength(0);
  });

  it('accepts a bounded 500-page selection payload through the File Manager metadata API', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const pageSelection = Array.from({ length: 500 }, (_, index) => ({
      pageNumber: index + 1,
      label: 'صفحه ' + (index + 1) + ' — ' + 'الف'.repeat(80),
      rotation: 0,
      order: index,
    }));
    const raw = JSON.stringify({ page_selection_context: 'shipment-registration', page_selection: pageSelection });
    expect(new TextEncoder().encode(raw).byteLength).toBeGreaterThan(32 * 1024);
    expect(new TextEncoder().encode(raw).byteLength).toBeLessThan(512 * 1024);
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: raw,
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; file?: FileRow };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(((body.file?.metadata as Record<string, unknown>)?.pageSelections as Record<string, unknown>)['shipment-registration']).toHaveLength(500);
  });

  it('rejects unknown page-selection contexts without changing existing associations', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, metadata: { pageSelections: { 'shipment-registration': [{ pageNumber: 1, label: 'بارنامه', rotation: 0, order: 0 }] } } };
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({
          page_selection_context: 'unknown-section',
          page_selection: [{ pageNumber: 2, label: 'صفحه دوم', rotation: 0, order: 0 }],
        }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe('INVALID_PDF_PAGE_SELECTION_CONTEXT');
    expect(db.batches).toHaveLength(0);
  });

  it('rejects selected-page metadata for non-PDF files without writing to D1', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, mime_type: 'image/jpeg' };
    const url = new URL('https://staging.example/api/file-manager/files/file-a');
    const response = await handleFileManagerApi(
      new Request(url, {
        method: 'PATCH',
        headers: { origin: url.origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: JSON.stringify({
          page_selection: [{ pageNumber: 1, label: 'صفحه', rotation: 0, order: 0 }],
        }),
      }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(400);
    expect(body.error).toBe('PDF_PAGE_SELECTION_REQUIRES_PDF');
    expect(db.batches).toHaveLength(0);
  });

  it('archives a file without deleting its Telegram asset and records an audit event', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    const url = new URL('https://staging.example/api/file-manager/files/file-a/archive');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'POST', headers: { origin: url.origin, 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; archived: boolean; error?: string };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.archived).toBe(true);
    expect(db.batches).toHaveLength(1);
    expect(db.batches[0][0].sql).toContain('UPDATE file_manager_files SET is_archived=1');
    expect(db.batches[0][0].sql).not.toContain('DELETE FROM');
    expect(db.batches[0][1].sql).toContain('INSERT INTO customs_os_audit_events');
    expect(db.batches[0][1].sql).toContain('WHERE changes() > 0');
  });

  it('allows only owner/admin to archive files', async () => {
    const db = new FakeD1();
    db.file = storedFile;
    const url = new URL('https://staging.example/api/file-manager/files/file-a/archive');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'POST', headers: { origin: url.origin, 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      { ...owner, role: 'broker' },
    );
    const body = await response.json() as { error: string };
    expect(response.status).toBe(403);
    expect(body.error).toBe('FILE_ARCHIVE_FORBIDDEN');
    expect(db.batches).toHaveLength(0);
  });

  it('restores an archived file without changing its Telegram storage reference', async () => {
    const db = new FakeD1();
    db.file = { ...storedFile, is_archived: 1 };
    const url = new URL('https://staging.example/api/file-manager/files/file-a/restore');
    const response = await handleFileManagerApi(
      new Request(url, { method: 'POST', headers: { origin: url.origin, 'sec-fetch-site': 'same-origin' } }),
      db,
      url,
      owner,
    );
    const body = await response.json() as { ok: boolean; restored: boolean; error?: string };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.restored).toBe(true);
    expect(db.batches[0][0].sql).toContain('UPDATE file_manager_files SET is_archived=0');
    expect(db.batches[0][1].sql).toContain('WHERE changes() > 0');
  });

});
