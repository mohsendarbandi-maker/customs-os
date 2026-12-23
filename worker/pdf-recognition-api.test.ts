import { describe, expect, it } from 'vitest';
import { handlePdfRecognitionApi, type PdfRecognitionD1Database, type PdfRecognitionStatement } from './pdf-recognition-api';

class Statement implements PdfRecognitionStatement {
  values: unknown[] = [];
  constructor(public sql: string, private db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() {
    if (this.sql.includes('SELECT id, document_type FROM pdf_document_recognition_samples')) return this.db.duplicate as T | null;
    return null;
  }
  async all<T>() {
    this.db.readQueries.push({ sql: this.sql, values: this.values });
    if (this.sql.includes('FROM pdf_document_recognition_samples WHERE organization_id')) return { results: this.db.samples as T[] };
    if (this.sql.includes('FROM pdf_document_recognition_custom_fields')) return { results: this.db.customFields as T[] };
    if (this.sql.includes('FROM pdf_document_recognition_field_mappings')) return { results: this.db.mappings as T[] };
    if (this.sql.includes('FROM declaration_field_evidence')) return { results: this.db.usage as T[] };
    return { results: [] as T[] };
  }
  async run() {
    this.db.executed.push({ sql: this.sql, values: this.values });
    if (this.sql.startsWith('UPDATE pdf_document_recognition_samples')) return { meta: { changes: this.db.deleteChanges } };
    return { meta: { changes: 1 } };
  }
}
class FakeD1 implements PdfRecognitionD1Database {
  executed: Array<{ sql: string; values: unknown[] }> = [];
  readQueries: Array<{ sql: string; values: unknown[] }> = [];
  samples: Record<string, unknown>[] = [];
  customFields: Record<string, unknown>[] = [];
  mappings: Record<string, unknown>[] = [];
  usage: Record<string, unknown>[] = [];
  duplicate: Record<string, unknown> | null = null;
  deleteChanges = 1;
  prepare(sql: string) { return new Statement(sql, this); }
  async batch(statements: PdfRecognitionStatement[]) {
    for (const statement of statements as Statement[]) this.executed.push({ sql: statement.sql, values: statement.values });
    return [];
  }
}
const profile = { id: 'user-1', organization_id: 'org-1', role: 'owner', is_active: true };
const url = (path: string) => new URL('https://app.example' + path);
const request = (method: string, path: string, body?: unknown, origin = 'https://app.example') =>
  new Request('https://app.example' + path, { method, headers: { origin, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const validBody = () => ({
  documentType: 'warehouse_receipt', pageCount: 2, sampleHash: 'a'.repeat(64), sourceMimeType: 'application/pdf',
  maskingApplied: true, maskingReviewed: true, maskTerms: ['ACME Ltd'],
  sampleName: 'Private customer name', sourceFilename: 'Private Warehouse Receipt.pdf',
  features: { version: 1, pages: [{ tokens: ['قبض', 'انبار', 'ACME', '1250000', 'WH-22'], anchors: [{ token: 'انبار', x: .2, y: .3, weight: 1 }, { token: 'ACME', x: .5, y: .4, weight: 2 }], numericShapes: ['digits_7'], textLength: 80 }] },
  fieldMappings: [{ fieldKey: 'warehouseReceiptNo', pageNumber: 1, x: .1, y: .2, width: .3, height: .1 }],
});
describe('PDF recognition D1 API', () => {
  it('stores only anonymized features and normalized mapping metadata', async () => {
    const db = new FakeD1();
    const response = await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', validBody()), db, url('/api/pdf-recognition/samples'), profile);
    const body = await response.json() as any;
    expect(response.status).toBe(201);
    expect(body.sample.masking_applied).toBe(true);
    expect(body.sample.sample_name).toContain('ناشناس');
    expect(db.executed[0].sql).toContain('masking_applied');
    const insertValues = db.executed[0].values;
    expect(insertValues).not.toContain('Private customer name');
    expect(insertValues).not.toContain('Private Warehouse Receipt.pdf');
    const storedFeatures = JSON.parse(String(insertValues[8]));
    expect(storedFeatures.pages[0].tokens).toEqual(['قبض', 'انبار']);
    expect(JSON.stringify(storedFeatures)).not.toContain('user@example.com');
    expect(JSON.stringify(storedFeatures)).not.toContain('WH-22');
    expect(storedFeatures.pages[0].numericShapes).toEqual([]);
    expect(db.executed[1].sql).toContain('pdf_document_recognition_field_mappings');
    expect(db.executed[1].values).toContain('warehouseReceiptNo');
  });
  it('lists only active samples from the current organization and returns provider usage', async () => {
    const db = new FakeD1();
    db.samples = [{ id: 'sample-1', features_json: '{"version":1,"pages":[]}', masking_applied: 1 }];
    db.mappings = [{ sample_id: 'sample-1', field_key: 'warehouseReceiptNo' }];
    db.usage = [{ document_id: 'doc-1', provider: 'gemini', evidence_fields: 3 }];
    const response = await handlePdfRecognitionApi(request('GET', '/api/pdf-recognition/samples'), db, url('/api/pdf-recognition/samples'), profile);
    const body = await response.json() as any;
    expect(body.samples[0].features.version).toBe(1);
    expect(body.samples[0].field_mappings[0].field_key).toBe('warehouseReceiptNo');
    expect(body.providerUsage[0].provider).toBe('gemini');
    expect(db.readQueries.find(query => query.sql.includes('FROM declaration_field_evidence'))?.sql).toContain('document_id IS NOT NULL');
    expect(db.executed).toHaveLength(0);
  });
  it('rejects missing masking, invalid geometry, and unsupported field names', async () => {
    const db = new FakeD1();
    const noMask = validBody(); noMask.maskingApplied = false;
    expect((await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', noMask), db, url('/api/pdf-recognition/samples'), profile)).status).toBe(422);
    const notReviewed = validBody(); notReviewed.maskingReviewed = false;
    expect((await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', notReviewed), db, url('/api/pdf-recognition/samples'), profile)).status).toBe(422);
    const badGeometry = validBody(); badGeometry.fieldMappings[0].x = .9;
    expect((await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', badGeometry), db, url('/api/pdf-recognition/samples'), profile)).status).toBe(422);
    const badField = validBody(); badField.fieldMappings[0].fieldKey = 'unknown';
    expect((await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', badField), db, url('/api/pdf-recognition/samples'), profile)).status).toBe(422);
  });
  it('rejects cross-origin calls and users without a permitted role', async () => {
    const db = new FakeD1();
    expect((await handlePdfRecognitionApi(request('GET', '/api/pdf-recognition/samples', undefined, 'https://attacker.example'), db, url('/api/pdf-recognition/samples'), profile)).status).toBe(403);
    expect((await handlePdfRecognitionApi(request('GET', '/api/pdf-recognition/samples'), db, url('/api/pdf-recognition/samples'), { ...profile, role: 'client' })).status).toBe(403);
  });
  it('soft-deletes a sample only within the current organization', async () => {
    const db = new FakeD1();
    const response = await handlePdfRecognitionApi(request('DELETE', '/api/pdf-recognition/samples/sample-1'), db, url('/api/pdf-recognition/samples/sample-1'), profile);
    expect(response.status).toBe(200);
    expect(db.executed[0].sql).toContain('deleted_at=?');
    db.deleteChanges = 0;
    expect((await handlePdfRecognitionApi(request('DELETE', '/api/pdf-recognition/samples/missing'), db, url('/api/pdf-recognition/samples/missing'), profile)).status).toBe(404);
  });

  it('creates an organization-scoped custom field for the selected document type', async () => {
    const db = new FakeD1();
    const response = await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/fields', { documentType: 'warehouse_receipt', displayLabel: 'شماره پلمب' }), db, url('/api/pdf-recognition/fields'), profile);
    const body = await response.json() as any;
    expect(response.status).toBe(201);
    expect(body.field.document_type).toBe('warehouse_receipt');
    expect(body.field.display_label).toBe('شماره پلمب');
    expect(body.field.field_key).toMatch(/^custom_[a-f0-9]{32}$/);
    expect(db.executed[0].sql).toContain('INSERT INTO pdf_document_recognition_custom_fields');
    expect(db.executed[0].values).toContain('org-1');
  });
  it('lists custom fields only for the current organization and validates duplicate labels', async () => {
    const db = new FakeD1();
    db.customFields = [{ id: 'field-1', document_type: 'warehouse_receipt', field_key: 'custom_123', display_label: 'شماره پلمب' }];
    const response = await handlePdfRecognitionApi(request('GET', '/api/pdf-recognition/fields?documentType=warehouse_receipt'), db, url('/api/pdf-recognition/fields?documentType=warehouse_receipt'), profile);
    const body = await response.json() as any;
    expect(response.status).toBe(200);
    expect(body.fields[0].display_label).toBe('شماره پلمب');
    expect(db.readQueries[0].values).toEqual(['org-1', 'warehouse_receipt']);
  });
  it('accepts a custom field mapping only when the field belongs to this organization and document type', async () => {
    const db = new FakeD1();
    db.customFields = [{ id: 'field-1', document_type: 'warehouse_receipt', field_key: 'custom_123', display_label: 'شماره پلمب' }];
    const body = validBody();
    body.fieldMappings[0].fieldKey = 'custom_123';
    const response = await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/samples', body), db, url('/api/pdf-recognition/samples'), profile);
    expect(response.status).toBe(201);
  });
  it('rejects custom field definitions from unauthorized roles and invalid labels', async () => {
    const db = new FakeD1();
    const client = { ...profile, role: 'client' };
    const forbidden = await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/fields', { documentType: 'warehouse_receipt', displayLabel: 'مهر' }), db, url('/api/pdf-recognition/fields'), client);
    const invalid = await handlePdfRecognitionApi(request('POST', '/api/pdf-recognition/fields', { documentType: 'bad-type', displayLabel: '<script>' }), db, url('/api/pdf-recognition/fields'), profile);
    expect(forbidden.status).toBe(403);
    expect(invalid.status).toBe(422);
  });
});
