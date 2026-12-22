export interface PdfRecognitionStatement {
  bind(...values: unknown[]): PdfRecognitionStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PdfRecognitionDatabase {
  prepare(sql: string): PdfRecognitionStatement;
}
export interface PdfRecognitionProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}
const BASE = '/api/pdf-studio/recognition-samples';
const ALLOWED_ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const readBody = async (request: Request) => {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 1_200_000) return null;
  try {
    const body = await request.json() as unknown;
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch { return null; }
};
const clean = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;
const serialize = (row: Record<string, unknown>) => {
  let features: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(String(row.features_json || '{}')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) features = parsed as Record<string, unknown>;
  } catch { /* malformed legacy rows remain visible as empty features */ }
  return {
    id: row.id,
    document_type: row.document_type,
    sample_name: row.sample_name,
    source_filename: row.source_filename,
    source_mime_type: row.source_mime_type,
    sample_hash: row.sample_hash,
    page_count: Number(row.page_count || 0),
    features,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};
export const handlePdfRecognitionApi = async (
  request: Request,
  db: PdfRecognitionDatabase,
  url: URL,
  profile: PdfRecognitionProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.organization_id || !profile.id || !ALLOWED_ROLES.has(profile.role)) return fail('FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (request.method === 'GET' && url.pathname === BASE) {
    const rows = await db.prepare(
      'SELECT id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_at,updated_at ' +
      'FROM pdf_document_recognition_samples WHERE organization_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 300',
    ).bind(profile.organization_id).all<Record<string, unknown>>();
    return json({ ok: true, items: rows.results.map(serialize) });
  }
  if (request.method === 'POST' && url.pathname === BASE) {
    const body = await readBody(request);
    if (!body) return fail('INVALID_JSON_BODY', 400);
    const documentType = clean(body.documentType, 120);
    const sampleName = clean(body.sampleName, 180);
    const sourceFilename = clean(body.sourceFilename, 180);
    const sourceMimeType = clean(body.sourceMimeType, 80) || 'application/pdf';
    const sampleHash = clean(body.sampleHash, 64);
    const pageCount = Number(body.pageCount);
    const features = body.features;
    if (!documentType || !sampleName || !sourceFilename || !sampleHash || !/^[a-f0-9]{64}$/i.test(sampleHash)) return fail('INVALID_SAMPLE_METADATA', 422);
    if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 100) return fail('INVALID_SAMPLE_PAGE_COUNT', 422);
    if (!features || typeof features !== 'object' || Array.isArray(features)) return fail('INVALID_SAMPLE_FEATURES', 422);
    const featuresJson = JSON.stringify(features);
    if (featuresJson.length > 900_000) return fail('SAMPLE_FEATURES_TOO_LARGE', 413);
    const existing = await db.prepare(
      'SELECT id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_at,updated_at ' +
      'FROM pdf_document_recognition_samples WHERE organization_id=? AND document_type=? AND sample_hash=? AND deleted_at IS NULL LIMIT 1',
    ).bind(profile.organization_id, documentType, sampleHash).first<Record<string, unknown>>();
    const now = new Date().toISOString();
    if (existing) {
      await db.prepare(
        'UPDATE pdf_document_recognition_samples SET sample_name=?,source_filename=?,source_mime_type=?,page_count=?,features_json=?,updated_at=? ' +
        'WHERE id=? AND organization_id=? AND deleted_at IS NULL',
      ).bind(sampleName, sourceFilename, sourceMimeType, pageCount, featuresJson, now,
        String(existing.id), profile.organization_id).run();
      const refreshed = await db.prepare(
        'SELECT id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_at,updated_at ' +
        'FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? LIMIT 1',
      ).bind(String(existing.id), profile.organization_id).first<Record<string, unknown>>();
      return json({ ok: true, duplicate: true, updated: true, item: serialize(refreshed || { ...existing, sample_name: sampleName, source_filename: sourceFilename, source_mime_type: sourceMimeType, page_count: pageCount, features_json: featuresJson, updated_at: now }) });
    }
    const id = crypto.randomUUID();
    await db.prepare(
      'INSERT INTO pdf_document_recognition_samples ' +
      '(id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,deleted_at) ' +
      'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)',
    ).bind(id, profile.organization_id, documentType, sampleName, sourceFilename, sourceMimeType, sampleHash,
      pageCount, featuresJson, profile.id, now, now).run();
    const saved = await db.prepare(
      'SELECT id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_at,updated_at ' +
      'FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? LIMIT 1',
    ).bind(id, profile.organization_id).first<Record<string, unknown>>();
    if (!saved) return fail('SAMPLE_SAVE_NOT_CONFIRMED', 503);
    return json({ ok: true, duplicate: false, item: serialize(saved) }, 201);
  }
  if (request.method === 'DELETE' && url.pathname.startsWith(BASE + '/')) {
    const id = decodeURIComponent(url.pathname.slice(BASE.length + 1));
    if (!id || id.length > 128 || id.includes('/')) return fail('INVALID_SAMPLE_ID', 400);
    const now = new Date().toISOString();
    const result = await db.prepare(
      'UPDATE pdf_document_recognition_samples SET deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL',
    ).bind(now, now, id, profile.organization_id).run();
    if (!result.meta?.changes) return fail('SAMPLE_NOT_FOUND', 404);
    return json({ ok: true, deleted: true });
  }
  return fail('METHOD_NOT_ALLOWED', 405);
};
