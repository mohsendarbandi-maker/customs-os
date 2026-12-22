import { describe, expect, it } from 'vitest';
import { handlePdfRecognitionApi, type PdfRecognitionDatabase, type PdfRecognitionStatement } from './pdf-recognition-api';

class Statement implements PdfRecognitionStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>() { return this.db.first<T>(this.sql, this.values); }
  async all<T = Record<string, unknown>>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return this.db.run(this.sql, this.values); }
}
class FakeD1 implements PdfRecognitionDatabase {
  rows: Array<Record<string, unknown>> = [];
  writes: string[] = [];
  prepare(sql: string) { return new Statement(sql, this); }
  first<T>(sql: string, values: unknown[]): T | null {
    if (sql.includes('WHERE id=? AND organization_id=?')) {
      return (this.rows.find(row => row.id === values[0] && row.organization_id === values[1] && !row.deleted_at) || null) as T | null;
    }
    if (sql.includes('WHERE organization_id=? AND document_type=? AND sample_hash=?')) {
      return (this.rows.find(row => row.organization_id === values[0] && row.document_type === values[1] && row.sample_hash === values[2] && !row.deleted_at) || null) as T | null;
    }
    return null;
  }
  all<T>(sql: string, values: unknown[]) {
    if (sql.includes('FROM pdf_document_recognition_samples')) {
      return { results: this.rows.filter(row => row.organization_id === values[0] && !row.deleted_at) as T[] };
    }
    return { results: [] as T[] };
  }
  run(sql: string, values: unknown[]) {
    this.writes.push(sql);
    if (sql.startsWith('INSERT INTO pdf_document_recognition_samples')) {
      this.rows.push({
        id: values[0], organization_id: values[1], document_type: values[2], sample_name: values[3],
        source_filename: values[4], source_mime_type: values[5], sample_hash: values[6],
        page_count: values[7], features_json: values[8], created_by: values[9], created_at: values[10], updated_at: values[11],
      });
    } else if (sql.startsWith('UPDATE pdf_document_recognition_samples SET deleted_at')) {
      const row = this.rows.find(item => item.id === values[2] && item.organization_id === values[3]);
      if (row) row.deleted_at = values[0];
    } else if (sql.startsWith('UPDATE pdf_document_recognition_samples SET document_type')) {
      const row = this.rows.find(item => item.id === values[7] && item.organization_id === values[8]);
      if (row) Object.assign(row, { document_type: values[0], sample_name: values[1], source_filename: values[2],
        source_mime_type: values[3], page_count: values[4], features_json: values[5], updated_at: values[6] });
    }
    return { meta: { changes: 1 } };
  }
}
const profile = { id: 'user-1', organization_id: 'org-1', role: 'owner', is_active: true };
const page = { tokens: ['قبض', 'انبار'], anchors: [{ token: 'شماره', x: 0.2, y: 0.3, weight: 1 }],
  numericShapes: ['digits_8'], textLength: 20 };
const sampleBody = {
  documentType: 'قبض انبار رو', sampleName: 'نمونه قبض انبار', sourceFilename: 'receipt.pdf',
  sourceMimeType: 'application/pdf', sampleHash: 'a'.repeat(64), pageCount: 1,
  features: { version: 1, featureSource: 'local-text-and-ocr', documentTypeCode: 'WAREHOUSE_RECEIPT',
    pages: [page], targetFields: [{ key: 'warehouseReceiptNo', label: 'شماره قبض انبار', stage: 'pre_declaration' }] },
};
const makeRequest = (method: string, path: string, body?: unknown) => new Request('https://customs.example' + path, {
  method, headers: { origin: 'https://customs.example', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe('PDF recognition D1 API', () => {
  it('stores field targets with local OCR features and lists only the requesting organization samples', async () => {
    const db = new FakeD1();
    const saved = await handlePdfRecognitionApi(makeRequest('POST', '/api/pdf-recognition/samples', sampleBody),
      db, new URL('https://customs.example/api/pdf-recognition/samples'), profile);
    expect(saved.status).toBe(201);
    const listed = await handlePdfRecognitionApi(makeRequest('GET', '/api/pdf-recognition/samples'),
      db, new URL('https://customs.example/api/pdf-recognition/samples'), profile);
    const result = await listed.json() as { items: Array<{ features: { targetFields: Array<{ key: string }> } }> };
    expect(result.items).toHaveLength(1);
    expect(result.items[0].features.targetFields[0].key).toBe('warehouseReceiptNo');
  });

  it('rejects an invalid hash or feature/page mismatch', async () => {
    const db = new FakeD1();
    const response = await handlePdfRecognitionApi(makeRequest('POST', '/api/pdf-recognition/samples', {
      ...sampleBody, sampleHash: 'not-a-hash', pageCount: 2,
    }), db, new URL('https://customs.example/api/pdf-recognition/samples'), profile);
    expect(response.status).toBe(422);
    expect(db.writes).toHaveLength(0);
  });

  it('soft-deletes an organization-owned sample without issuing SQL DELETE', async () => {
    const db = new FakeD1();
    const create = await handlePdfRecognitionApi(makeRequest('POST', '/api/pdf-recognition/samples', sampleBody),
      db, new URL('https://customs.example/api/pdf-recognition/samples'), profile);
    const saved = await create.json() as { sample: { id: string } };
    const deleted = await handlePdfRecognitionApi(makeRequest('DELETE', '/api/pdf-recognition/samples/' + saved.sample.id),
      db, new URL('https://customs.example/api/pdf-recognition/samples/' + saved.sample.id), profile);
    expect(deleted.status).toBe(200);
    expect(db.writes.some(sql => sql.startsWith('DELETE'))).toBe(false);
    expect(db.rows[0].deleted_at).toBeTruthy();
  });

  it('rejects cross-origin requests', async () => {
    const db = new FakeD1();
    const request = new Request('https://customs.example/api/pdf-recognition/samples', {
      method: 'GET', headers: { origin: 'https://attacker.example' },
    });
    const response = await handlePdfRecognitionApi(request, db,
      new URL('https://customs.example/api/pdf-recognition/samples'), profile);
    expect(response.status).toBe(403);
  });
});
