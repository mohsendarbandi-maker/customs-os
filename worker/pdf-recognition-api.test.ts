import { describe, expect, it } from 'vitest';
import {
  handlePdfRecognitionApi,
  type PdfRecognitionDatabase,
  type PdfRecognitionStatement,
} from './pdf-recognition-api';

type Row = Record<string, unknown>;
class Statement implements PdfRecognitionStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Row>() { return this.db.first<T>(this.sql, this.values); }
  async all<T = Row>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return this.db.run(this.sql, this.values); }
}
class FakeD1 implements PdfRecognitionDatabase {
  rows: Row[] = [];
  statements: string[] = [];
  prepare(sql: string) { return new Statement(sql, this); }
  first<T>(sql: string, values: unknown[]): T | null {
    this.statements.push(sql);
    if (sql.includes('WHERE organization_id=? AND document_type=? AND sample_hash=?')) {
      return (this.rows.find(row => row.organization_id === values[0] &&
        row.document_type === values[1] && row.sample_hash === values[2] && row.deleted_at == null) || null) as T | null;
    }
    if (sql.includes('WHERE id=? AND organization_id=?')) {
      return (this.rows.find(row => row.id === values[0] && row.organization_id === values[1]) || null) as T | null;
    }
    return null;
  }
  all<T>(sql: string, values: unknown[]) {
    this.statements.push(sql);
    if (sql.includes('FROM pdf_document_recognition_samples')) {
      return { results: this.rows.filter(row => row.organization_id === values[0] && row.deleted_at == null) as T[] };
    }
    return { results: [] as T[] };
  }
  run(sql: string, values: unknown[]) {
    this.statements.push(sql);
    if (sql.includes('INSERT INTO pdf_document_recognition_samples')) {
      const [id, organization_id, document_type, sample_name, source_filename, source_mime_type,
        sample_hash, page_count, features_json, created_by, created_at, updated_at] = values;
      this.rows.push({ id, organization_id, document_type, sample_name, source_filename,
        source_mime_type, sample_hash, page_count, features_json, created_by, created_at, updated_at, deleted_at: null });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('UPDATE pdf_document_recognition_samples SET sample_name=?')) {
      const row = this.rows.find(item => item.id === values[6] && item.organization_id === values[7] && item.deleted_at == null);
      if (row) {
        [row.sample_name, row.source_filename, row.source_mime_type, row.page_count, row.features_json, row.updated_at] = values.slice(0, 6);
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (sql.includes('UPDATE pdf_document_recognition_samples SET deleted_at=?')) {
      const row = this.rows.find(item => item.id === values[2] && item.organization_id === values[3] && item.deleted_at == null);
      if (row) { row.deleted_at = values[0]; row.updated_at = values[1]; return { meta: { changes: 1 } }; }
      return { meta: { changes: 0 } };
    }
    return { meta: { changes: 0 } };
  }
}
const profile = { id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: true };
const url = new URL('https://app.example/api/pdf-studio/recognition-samples');
const request = (method: string, body?: unknown, path = url.pathname, origin = 'https://app.example') =>
  new Request('https://app.example' + path, {
    method,
    headers: { ...(method === 'GET' ? {} : { origin }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const sample = {
  documentType: 'BILL_OF_LADING',
  sampleName: 'نمونه بارنامه',
  sourceFilename: 'bl.pdf',
  sourceMimeType: 'application/pdf',
  sampleHash: 'a'.repeat(64),
  pageCount: 2,
  features: { version: 2, extractionProfile: { stage: 'shipment', fields: ['billOfLading', 'vesselName'] } },
};

describe('PDF recognition D1 API', () => {
  it('stores and reads sample metadata and extraction field profiles', async () => {
    const db = new FakeD1();
    const saved = await handlePdfRecognitionApi(request('POST', sample), db, url, profile);
    expect(saved.status).toBe(201);
    const savedBody = await saved.json() as any;
    expect(savedBody.item.features.extractionProfile.fields).toEqual(['billOfLading', 'vesselName']);

    const listed = await handlePdfRecognitionApi(request('GET'), db, url, profile);
    const listBody = await listed.json() as any;
    expect(listBody.items).toHaveLength(1);
    expect(listBody.items[0].document_type).toBe('BILL_OF_LADING');
  });
  it('returns the existing row for an identical document sample without duplicating it', async () => {
    const db = new FakeD1();
    await handlePdfRecognitionApi(request('POST', sample), db, url, profile);
    const revisedSample = {
      ...sample,
      sampleName: 'نمونه بارنامه اصلاح‌شده',
      features: { version: 2, extractionProfile: { stage: 'shipment', fields: ['billOfLading', 'vesselName', 'voyageNo'] } },
    };
    const second = await handlePdfRecognitionApi(request('POST', revisedSample), db, url, profile);
    const body = await second.json() as any;
    expect(body.duplicate).toBe(true);
    expect(body.updated).toBe(true);
    expect(body.item.sample_name).toBe('نمونه بارنامه اصلاح‌شده');
    expect(body.item.features.extractionProfile.fields).toContain('voyageNo');
    expect(db.rows).toHaveLength(1);
  });
  it('soft-deletes a sample without physically removing its history', async () => {
    const db = new FakeD1();
    await handlePdfRecognitionApi(request('POST', sample), db, url, profile);
    const id = String(db.rows[0].id);
    const deleteUrl = new URL(url.pathname + '/' + id, url.origin);
    const deleted = await handlePdfRecognitionApi(request('DELETE', undefined, deleteUrl.pathname), db, deleteUrl, profile);
    expect(deleted.status).toBe(200);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].deleted_at).toBeTruthy();
    const listed = await handlePdfRecognitionApi(request('GET'), db, url, profile);
    expect((await listed.json() as any).items).toHaveLength(0);
  });
  it('rejects cross-origin and disallowed-role requests', async () => {
    const db = new FakeD1();
    const crossOrigin = await handlePdfRecognitionApi(request('POST', sample, url.pathname, 'https://evil.example'), db, url, profile);
    expect(crossOrigin.status).toBe(403);
    const denied = await handlePdfRecognitionApi(request('GET'), db, url, { ...profile, role: 'client' });
    expect(denied.status).toBe(403);
  });
});
