export interface PdfRecognitionD1Statement {
  bind(...values: unknown[]): PdfRecognitionD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PdfRecognitionD1Database {
  prepare(sql: string): PdfRecognitionD1Statement;
  batch(statements: PdfRecognitionD1Statement[]): Promise<unknown[]>;
}
export interface PdfRecognitionProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}
type SampleRow = {
  id: string;
  organization_id: string;
  document_type: string;
  sample_name: string;
  source_filename: string;
  source_mime_type: string;
  sample_hash: string;
  page_count: number;
  features_json: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};
const BASE = '/api/pdf-recognition/samples';
const ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const normalize = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const readBody = async (request: Request): Promise<Record<string, unknown> | null> => {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 700_000) return null;
  try {
    const raw = await request.text();
    if (!raw || raw.length > 700_000) return null;
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
};
const parseId = (pathname: string) => {
  if (!pathname.startsWith(BASE + '/')) return null;
  const raw = pathname.slice(BASE.length + 1);
  try {
    const value = decodeURIComponent(raw);
    return value && !value.includes('/') && value.length <= 128 ? value : null;
  } catch { return null; }
};
const sanitizeFieldMappings = (value: unknown): Record<string, string> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,80}$/.test(key) || typeof raw !== 'string') continue;
    const label = raw.trim().slice(0, 300);
    if (label) result[key] = label;
  }
  return result;
};
const serializeSample = (row: SampleRow) => {
  let features: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.features_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) features = parsed as Record<string, unknown>;
  } catch { features = {}; }
  const fieldMappings = sanitizeFieldMappings(features.fieldMappings);
  return {
    id: row.id,
    document_type: row.document_type,
    sample_name: row.sample_name,
    source_filename: row.source_filename,
    source_mime_type: row.source_mime_type,
    sample_hash: row.sample_hash,
    page_count: Number(row.page_count || 0),
    features: { ...features, fieldMappings },
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};
const listSamples = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile) => {
  const result = await db.prepare(
    'SELECT id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at ' +
    'FROM pdf_document_recognition_samples WHERE organization_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 200',
  ).bind(profile.organization_id).all<SampleRow>();
  return json({ ok: true, samples: result.results.map(serializeSample) });
};
const saveSample = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile, body: Record<string, unknown>) => {
  const documentType = normalize(body.documentType, 120);
  const sampleName = normalize(body.sampleName, 180);
  const sourceFilename = normalize(body.sourceFilename, 180);
  const sourceMimeType = normalize(body.sourceMimeType, 100) || 'application/pdf';
  const sampleHash = typeof body.sampleHash === 'string' ? body.sampleHash.trim().toLowerCase() : '';
  const pageCount = Number(body.pageCount);
  if (!documentType || !sampleName || !sourceFilename || !/^[0-9a-f]{64}$/.test(sampleHash) ||
      !Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 100) {
    return fail('INVALID_PDF_RECOGNITION_SAMPLE', 422);
  }
  const featuresValue = body.features && typeof body.features === 'object' && !Array.isArray(body.features)
    ? body.features as Record<string, unknown> : null;
  if (!featuresValue) return fail('INVALID_PDF_RECOGNITION_FEATURES', 422);
  const pages = Array.isArray(featuresValue.pages) ? featuresValue.pages.slice(0, 100) : [];
  const fieldMappings = sanitizeFieldMappings(featuresValue.fieldMappings);
  if (pages.length > pageCount) return fail('INVALID_PDF_RECOGNITION_PAGE_COUNT', 422);
  const features = {
    version: Number.isSafeInteger(featuresValue.version) ? Number(featuresValue.version) : 1,
    featureSource: normalize(featuresValue.featureSource, 80) || 'local-text-and-ocr',
    pages,
    fieldMappings,
  };
  const featuresJson = JSON.stringify(features);
  if (featuresJson.length > 500_000) return fail('PDF_RECOGNITION_FEATURES_TOO_LARGE', 413);
  const now = new Date().toISOString();
  const existing = await db.prepare(
    'SELECT id FROM pdf_document_recognition_samples WHERE organization_id=? AND document_type=? AND sample_hash=? AND deleted_at IS NULL LIMIT 1',
  ).bind(profile.organization_id, documentType, sampleHash).first<{ id: string }>();
  if (existing) {
    await db.prepare(
      'UPDATE pdf_document_recognition_samples SET sample_name=?,source_filename=?,source_mime_type=?,page_count=?,features_json=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL',
    ).bind(sampleName, sourceFilename, sourceMimeType, pageCount, featuresJson, now, existing.id, profile.organization_id).run();
    const saved = await db.prepare(
      'SELECT id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? LIMIT 1',
    ).bind(existing.id, profile.organization_id).first<SampleRow>();
    return saved ? json({ ok: true, sample: serializeSample(saved), updated: true }) : fail('PDF_RECOGNITION_SAMPLE_SAVE_FAILED', 500);
  }
  const id = crypto.randomUUID();
  await db.prepare(
    'INSERT INTO pdf_document_recognition_samples (id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?, ?,NULL)',
  ).bind(id, profile.organization_id, documentType, sampleName, sourceFilename, sourceMimeType, sampleHash, pageCount, featuresJson, profile.id, now, now).run();
  const saved = await db.prepare(
    'SELECT id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? LIMIT 1',
  ).bind(id, profile.organization_id).first<SampleRow>();
  return saved ? json({ ok: true, sample: serializeSample(saved), updated: false }, 201) : fail('PDF_RECOGNITION_SAMPLE_SAVE_FAILED', 500);
};
const softDeleteSample = async (db: PdfRecognitionD1Database, profile: PdfRecognitionProfile, id: string) => {
  const now = new Date().toISOString();
  const result = await db.prepare(
    'UPDATE pdf_document_recognition_samples SET deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL',
  ).bind(now, now, id, profile.organization_id).run();
  return Number(result.meta?.changes || 0) > 0 ? json({ ok: true, deleted: true }) : fail('PDF_RECOGNITION_SAMPLE_NOT_FOUND', 404);
};
export const handlePdfRecognitionApi = async (
  request: Request,
  db: PdfRecognitionD1Database,
  url: URL,
  profile: PdfRecognitionProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.organization_id || !profile.id || !ROLES.has(profile.role)) return fail('FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  try {
    if (url.pathname === BASE && request.method === 'GET') return await listSamples(db, profile);
    if (url.pathname === BASE && request.method === 'POST') {
      const body = await readBody(request);
      return body ? await saveSample(db, profile, body) : fail('INVALID_JSON_BODY', 400);
    }
    const sampleId = parseId(url.pathname);
    if (sampleId && request.method === 'DELETE') return await softDeleteSample(db, profile, sampleId);
    return fail('METHOD_NOT_ALLOWED', 405);
  } catch (error) {
    console.error('[PDF recognition API]', error instanceof Error ? error.message : String(error));
    return fail('PDF_RECOGNITION_API_NOT_READY', 503);
  }
};
