export interface PdfRecognitionStatement {
  bind(...values: unknown[]): PdfRecognitionStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PdfRecognitionD1Database {
  prepare(sql: string): PdfRecognitionStatement;
  batch(statements: PdfRecognitionStatement[]): Promise<unknown[]>;
}
export interface PdfRecognitionProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active?: boolean;
}
type FieldMapping = { fieldKey: string; pageNumber: number; x: number; y: number; width: number; height: number };
const BASE = '/api/pdf-recognition';
const ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const DOCUMENT_TYPES = new Set([
  'bill_of_lading', 'proforma_invoice', 'commercial_invoice', 'packing_list',
  'customs_clearance', 'warehouse_receipt', 'registration_order_permit',
  'certificate_of_origin', 'inspection_certificate', 'insurance_policy',
  'sata', 'technical_catalog', 'power_of_attorney',
]);
const FIELD_KEYS = new Set([
  'vesselType', 'regNumber', 'regDate', 'packageCount', 'warehouseReceiptNo',
  'warehouseReceiptDate', 'cargoDescription', 'originCountry', 'transactionCountry',
  'deliveryTerm', 'invoiceAmount', 'invoiceCurrency', 'bankBranchCode', 'bankName',
  'bankBranch', 'lcNumber', 'dutyRate', 'tariffCode', 'netWeight', 'grossWeight',
  'billOfLading', 'sataCode', 'insuranceIrr',
]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;
const parseBody = async (request: Request) => {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 1_200_000) return null;
  try {
    const body = await request.json() as unknown;
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch { return null; }
};
const normalizeTerm = (value: string) => value.normalize('NFKC').toLocaleLowerCase('fa').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').trim();
const sensitiveToken = (token: string) => {
  const value = token.trim();
  return !value || /\d{2,}/u.test(value) ||
    /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/iu.test(value) ||
    /^(?:\+?\d[\d ()-]{7,}\d)$/u.test(value) ||
    /^(?:\d{1,2}[./-]){1,2}\d{2,4}$/u.test(value);
};
const sanitizeFeatures = (value: unknown, terms: string[]): Record<string, unknown> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const root = value as Record<string, unknown>;
  if (root.version !== 1 || !Array.isArray(root.pages) || root.pages.length < 1 || root.pages.length > 100) return null;
  const normalizedTerms = terms.flatMap(term => normalizeTerm(term).split(/\s+/u)).filter(Boolean);
  const masked = (token: unknown) => {
    if (typeof token !== 'string') return true;
    const normalized = normalizeTerm(token);
    return sensitiveToken(token) || sensitiveToken(normalized) || normalizedTerms.some(term => normalized.includes(term));
  };
  const pages = root.pages.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const page = item as Record<string, unknown>;
    const tokens = Array.isArray(page.tokens) ? page.tokens.filter(token => !masked(token)).slice(0, 500) : [];
    const anchors = Array.isArray(page.anchors) ? page.anchors.filter(anchor => {
      if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) return false;
      return !masked((anchor as Record<string, unknown>).token);
    }).slice(0, 500) : [];
    return {
      tokens,
      anchors,
      numericShapes: [],
      textLength: Number.isFinite(Number(page.textLength)) ? Math.max(0, Math.min(100000, Number(page.textLength))) : 0,
    };
  });
  if (pages.some(page => page === null)) return null;
  return { version: 1, featureSource: 'anonymized-text-and-layout', pages };
};
const validateMappings = (input: unknown, pageCount: number, allowedFieldKeys: Set<string>): FieldMapping[] | null => {
  if (!Array.isArray(input) || input.length > 200) return null;
  const result: FieldMapping[] = [];
  const unique = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const fieldKey = typeof item.fieldKey === 'string' ? item.fieldKey.trim() : '';
    const pageNumber = Number(item.pageNumber);
    const coords = [item.x, item.y, item.width, item.height];
    if (!allowedFieldKeys.has(fieldKey) || !Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > pageCount ||
        !coords.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    const [x, y, width, height] = coords as number[];
    if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1.000001 || y + height > 1.000001) return null;
    const identity = fieldKey + ':' + pageNumber;
    if (unique.has(identity)) return null;
    unique.add(identity);
    result.push({ fieldKey, pageNumber, x, y, width, height });
  }
  return result;
};
const sampleRows = async (db: PdfRecognitionD1Database, organizationId: string) => {
  const samples = await db.prepare(
    'SELECT id, organization_id, document_type, sample_name, source_filename, source_mime_type, sample_hash, page_count, features_json, masking_applied, created_by, created_at, updated_at FROM pdf_document_recognition_samples WHERE organization_id=? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 200'
  ).bind(organizationId).all<Record<string, unknown>>();
  const mappings = await db.prepare(
    'SELECT id, sample_id, document_type, field_key, page_number, x, y, width, height, created_at FROM pdf_document_recognition_field_mappings WHERE organization_id=? ORDER BY sample_id, page_number, field_key'
  ).bind(organizationId).all<Record<string, unknown>>();
  const bySample = new Map<string, Record<string, unknown>[]>();
  for (const mapping of mappings.results) {
    const key = String(mapping.sample_id || '');
    bySample.set(key, [...(bySample.get(key) || []), mapping]);
  }
  return samples.results.map(row => {
    let features: unknown = {};
    try { features = JSON.parse(String(row.features_json || '{}')); } catch { features = {}; }
    return {
      id: row.id, document_type: row.document_type, sample_name: row.sample_name,
      source_filename: row.source_filename, source_mime_type: row.source_mime_type,
      page_count: row.page_count, features, field_mappings: bySample.get(String(row.id)) || [],
      masking_applied: Number(row.masking_applied) === 1, created_at: row.created_at,
    };
  });
};
const listCustomFields = async (db: PdfRecognitionD1Database, organizationId: string, documentType?: string) => {
  const result = await db.prepare(
    'SELECT id, organization_id, document_type, field_key, display_label, created_at FROM pdf_document_recognition_custom_fields WHERE organization_id=? AND deleted_at IS NULL' + (documentType ? ' AND document_type=?' : '') + ' ORDER BY document_type, display_label COLLATE NOCASE'
  ).bind(...(documentType ? [organizationId, documentType] : [organizationId])).all<Record<string, unknown>>();
  return result.results;
};
const createCustomField = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile, body: Record<string, unknown>) => {
  if (!['owner', 'admin', 'broker', 'accountant', 'warehouse'].includes(profile.role)) return fail('PDF_RECOGNITION_FIELD_WRITE_FORBIDDEN', 403);
  const documentType = text(body.documentType, 80);
  const displayLabel = text(body.displayLabel, 100);
  if (!documentType || !DOCUMENT_TYPES.has(documentType) || !displayLabel) return fail('INVALID_CUSTOM_RECOGNITION_FIELD', 422);
  if (/[<>\\u0000-\\u001f]/u.test(displayLabel)) return fail('INVALID_CUSTOM_RECOGNITION_FIELD', 422);
  const existing = (await listCustomFields(db, profile.organization_id, documentType))
    .find(item => String(item.display_label).normalize('NFKC').toLocaleLowerCase('fa') === displayLabel.normalize('NFKC').toLocaleLowerCase('fa'));
  if (existing) return json({ ok: true, duplicate: true, field: existing });
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const fieldKey = 'custom_' + id.replace(/-/g, '');
  await db.prepare('INSERT INTO pdf_document_recognition_custom_fields (id,organization_id,document_type,field_key,display_label,created_by,created_at,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,NULL)')
    .bind(id, profile.organization_id, documentType, fieldKey, displayLabel, profile.id, now, now).run();
  return json({ ok: true, field: { id, organization_id: profile.organization_id, document_type: documentType, field_key: fieldKey, display_label: displayLabel, created_at: now } }, 201);
};
const sampleIdFromPath = (pathname: string) => {
  const prefix = BASE + '/samples/';
  if (!pathname.startsWith(prefix)) return null;
  const raw = pathname.slice(prefix.length);
  try { const id = decodeURIComponent(raw); return id && id.length <= 128 && !id.includes('/') ? id : null; }
  catch { return null; }
};
const listSamples = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile) => {
  const samples = await sampleRows(db, profile.organization_id);
  const customFields = await listCustomFields(db, profile.organization_id);
  const usage = await db.prepare(
    'SELECT document_id, provider, COUNT(*) AS evidence_fields, MAX(created_at) AS last_used_at FROM declaration_field_evidence WHERE organization_id=? AND provider IS NOT NULL AND document_id IS NOT NULL GROUP BY document_id, provider ORDER BY last_used_at DESC LIMIT 500'
  ).bind(profile.organization_id).all<Record<string, unknown>>();
  return json({ ok: true, samples, customFields, providerUsage: usage.results });
};
const saveSample = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile, body: Record<string, unknown>) => {
  const documentType = text(body.documentType, 80);
  const pageCount = Number(body.pageCount);
  const mimeType = text(body.sourceMimeType, 80) || 'application/pdf';
  if (!documentType || !DOCUMENT_TYPES.has(documentType) || !Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 100 ||
      !['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) return fail('INVALID_PDF_RECOGNITION_SAMPLE', 422);
  if (body.maskingApplied !== true || body.maskingReviewed !== true) return fail('MASKING_REVIEW_REQUIRED', 422);
  const features = sanitizeFeatures(body.features, Array.isArray(body.maskTerms) ? body.maskTerms.filter((v): v is string => typeof v === 'string').slice(0, 100) : []);
  if (!features) return fail('INVALID_RECOGNITION_FEATURES', 422);
  const featuresJson = JSON.stringify(features);
  if (featuresJson.length > 900_000) return fail('RECOGNITION_FEATURES_TOO_LARGE', 413);
  const customFields = await listCustomFields(db, profile.organization_id, documentType);
  const allowedFieldKeys = new Set([...FIELD_KEYS, ...customFields.map(item => String(item.field_key))]);
  const mappings = validateMappings(body.fieldMappings, pageCount, allowedFieldKeys);
  if (!mappings) return fail('INVALID_FIELD_MAPPINGS', 422);
  const fingerprint = new TextEncoder().encode(documentType + '\\n' + featuresJson + '\\n' + JSON.stringify(mappings));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', fingerprint));
  const sampleHash = Array.from(digest).map(byte => byte.toString(16).padStart(2, '0')).join('');
  const existing = await db.prepare(
    'SELECT id, document_type FROM pdf_document_recognition_samples WHERE organization_id=? AND document_type=? AND sample_hash=? AND deleted_at IS NULL LIMIT 1'
  ).bind(profile.organization_id, documentType, sampleHash).first<Record<string, unknown>>();
  if (existing) return json({ ok: true, duplicate: true, sample: { id: existing.id, document_type: existing.document_type } });
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const sampleName = 'نمونه ناشناس · ' + documentType;
  const sourceFilename = 'sample-anonymized.' + (mimeType === 'application/pdf' ? 'pdf' : mimeType === 'image/png' ? 'png' : 'jpg');
  const statements: PdfRecognitionStatement[] = [
    db.prepare('INSERT INTO pdf_document_recognition_samples (id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,masking_applied) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)')
      .bind(id, profile.organization_id, documentType, sampleName, sourceFilename, mimeType, sampleHash, pageCount, featuresJson, profile.id, now, now),
  ];
  for (const mapping of mappings) {
    statements.push(db.prepare('INSERT INTO pdf_document_recognition_field_mappings (id,organization_id,sample_id,document_type,field_key,page_number,x,y,width,height,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), profile.organization_id, id, documentType, mapping.fieldKey, mapping.pageNumber, mapping.x, mapping.y, mapping.width, mapping.height, profile.id, now, now));
  }
  await db.batch(statements);
  return json({ ok: true, sample: { id, document_type: documentType, sample_name: sampleName, source_filename: sourceFilename, source_mime_type: mimeType, page_count: pageCount, features, field_mappings: mappings, masking_applied: true, created_at: now } }, 201);
};
const deleteSample = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile, sampleId: string) => {
  const now = new Date().toISOString();
  const result = await db.prepare('UPDATE pdf_document_recognition_samples SET deleted_at=?, updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL')
    .bind(now, now, sampleId, profile.organization_id).run();
  if ((result.meta?.changes || 0) !== 1) return fail('PDF_RECOGNITION_SAMPLE_NOT_FOUND', 404);
  return json({ ok: true, deleted: true });
};
export const handlePdfRecognitionApi = async (
  request: Request,
  db: PdfRecognitionD1Database,
  url: URL,
  profile: PdfRecognitionProfile,
): Promise<Response> => {
  if (!profile.is_active || !ROLES.has(profile.role)) return fail('PDF_RECOGNITION_FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('CROSS_ORIGIN_REQUEST', 403);
  if (url.pathname === BASE + '/samples' && request.method === 'GET') return await listSamples(db, profile);
  if (url.pathname === BASE + '/fields' && request.method === 'GET') {
    const documentType = url.searchParams.get('documentType') || undefined;
    if (documentType && !DOCUMENT_TYPES.has(documentType)) return fail('INVALID_DOCUMENT_TYPE', 422);
    return json({ ok: true, fields: await listCustomFields(db, profile.organization_id, documentType) });
  }
  if (url.pathname === BASE + '/fields' && request.method === 'POST') {
    const body = await parseBody(request);
    if (!body) return fail('INVALID_JSON_BODY', 400);
    return await createCustomField(db, profile, body);
  }
  if (url.pathname === BASE + '/samples' && request.method === 'POST') {
    const body = await parseBody(request);
    if (!body) return fail('INVALID_JSON_BODY', 400);
    return await saveSample(db, profile, body);
  }
  const sampleId = sampleIdFromPath(url.pathname);
  if (sampleId && request.method === 'DELETE') return await deleteSample(db, profile, sampleId);
  return fail('PDF_RECOGNITION_ROUTE_NOT_FOUND', 404);
};
