import { describe, expect, it } from 'vitest';
import {
  handleClientDocumentsApi,
  type ClientDocumentsDatabase,
  type ClientDocumentsStatement,
} from './client-documents-api';

class FakeStatement implements ClientDocumentsStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>() { return this.db.first<T>(this.sql, this.values); }
  async all<T = Record<string, unknown>>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return { meta: { changes: this.db.run(this.sql, this.values) } }; }
}

class FakeD1 implements ClientDocumentsDatabase {
  statements: string[] = [];
  values: unknown[][] = [];
  prepare(sql: string) { this.statements.push(sql); return new FakeStatement(sql, this); }
  first<T>(sql: string, values: unknown[]): T | null {
    if (sql.includes('FROM clients')) return { id: String(values[0]) } as unknown as T;
    throw new Error('Unexpected query: ' + sql);
  }
  all<T>(sql: string, values: unknown[]) {
    this.values.push(values);
    if (!sql.includes('FROM customs_documents')) throw new Error('Unexpected list query: ' + sql);
    return {
      results: [{
        id: 'doc-1',
        original_name: 'catalog.pdf',
        file_asset_id: 'asset-1',
        client_document_page_selection: '[{"pageNumber":2,"label":"کاتالوگ","rotation":0,"order":0}]',
      }] as unknown as T[],
    };
  }
  run() { return 1; }
}

const profile = { id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: true };

describe('client documents API page associations', () => {
  it('returns the client-documents page association from existing File Manager metadata', async () => {
    const db = new FakeD1();
    const url = new URL('https://app.example/api/clients/client-1/documents');
    const response = await handleClientDocumentsApi(
      new Request(url, { method: 'GET' }),
      db,
      url,
      profile,
    );
    const body = await response.json() as { ok: boolean; items: Array<Record<string, unknown>> };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.items[0].client_document_page_selection).toContain('pageNumber');
    expect(db.statements.some(sql => sql.includes('pageSelections') && sql.includes('client-documents'))).toBe(true);
    expect(db.values[0]).toEqual(['org-1', 'client-1']);
  });

  it('keeps the query tenant-scoped and linked to this client document only', async () => {
    const db = new FakeD1();
    const url = new URL('https://app.example/api/clients/client-1/documents');
    await handleClientDocumentsApi(new Request(url, { method: 'GET' }), db, url, profile);
    const query = db.statements.find(sql => sql.includes('FROM customs_documents')) || '';
    expect(query).toContain('organization_id=? AND client_id=?');
    expect(query).toContain('f.organization_id=customs_documents.organization_id');
    expect(query).toContain('f.customs_document_id=customs_documents.id');
  });
});
