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
export type PdfRecognitionTargetField = {
  key: string;
  label: string;
  stage: 'shipment' | 'pre_declaration';
  source_hint?: string;
};
export type PdfRecognitionFeatures = {
  version: number;
  featureSource: string;
  documentTypeCode?: string;
  pages: Array<{
    tokens: string[];
    anchors: Array<{ token: string; x: number; y: number; weight: number }>;
    numericShapes: string[];
    textLength: number;
  }>;
  targetFields: PdfRecognitionTargetField[];
};
type SampleRow = {
  id: string; organization_id: string; document_type: string; sample_name: string;
  source_filename: string; source_mime_type: string; sample_hash: string;
  page_count: number; features_json: string; created_by: string; created_at: string;
};
const BASE = '/api/pdf-recognition/samples';
const ALLOWED_ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const safeText = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;
const parseBody = async (request: Request) => {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY_BYTES) return null;
  try {
    const body = await request.json() as unknown;
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch { return null; }
};
const cleanTargetFields = (value: unknown): PdfRecognitionTargetField[] => {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 60).flatMap((item): PdfRecognitionTargetField[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    const key = safeText(row.key, 120);
    const label = safeText(row.label, 180);
    const stage = row.stage === 'shipment' || row.stage === 'pre_declaration' ? row.stage : null;
    if (!key || !label || !stage) return [];
    const sourceHint = safeText(row.source_hint, 500);
    return [{ key, label, stage, ...(sourceHint ? { source_hint: sourceHint } : {}) }];
  });
};
const cleanFeatures = (value: unknown): PdfRecognitionFeatures | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.pages) || raw.pages.length < 1 || raw.pages.length > 100) return null;
  const pages = raw.pages.flatMap((item): PdfRecognitionFeatures['pages'] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const page = item as Record<string, unknown>;
    const tokens = Array.isArray(page.tokens) ? page.tokens.filter((entry): entry is string => typeof entry === 'string').slice(0, 100) : [];
    const numericShapes = Array.isArray(page.numericShapes) ? page.numericShapes.filter((entry): entry is string => typeof entry === 'string').slice(0, 20) : [];
    const anchors = Array.isArray(page.anchors) ? page.anchors.slice(0, 120).flatMap((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
      const anchor = entry as Record<string, unknown>;
      if (typeof anchor.token !== 'string' || typeof anchor.x !== 'number' || typeof anchor.y !== 'number') return [];
      if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return [];
      return [{ token: anchor.token.slice(0, 80), x: Math.max(0, Math.min(1, anchor.x)),
        y: Math.max(0, Math.min(1, anchor.y)),
        weight: typeof anchor.weight === 'number' && Number.isFinite(anchor.weight) ? Math.max(0.1, Math.min(5, anchor.weight)) : 1 }];
    }) : [];
    return [{ tokens, numericShapes, anchors,
      textLength: typeof page.textLength === 'number' && Number.isFinite(page.textLength) ? Math.max(0, Math.min(100000, page.textLength)) : 0 }];
  });
  if (!pages.length) return null;
  const documentTypeCode = safeText(raw.documentTypeCode, 64);
  return {
    version: 1,
    featureSource: 'local-text-and-ocr',
    ...(documentTypeCode ? { documentTypeCode } : {}),
    pages,
    targetFields: cleanTargetFields(raw.targetFields),
  };
};
const serialize = (row: SampleRow) => {
  let features: PdfRecognitionFeatures = { version: 1, featureSource: 'local-text-and-ocr', pages: [], targetFields: [] };
  try { features = cleanFeatures(JSON.parse(row.features_json)) || features; } catch { /* keep a safe empty structure */ }
  return {
    id: row.id, document_type: row.document_type, sample_name: row.sample_name,
    source_filename: row.source_filename, source_mime_type: row.source_mime_type,
    sample_hash: row.sample_hash, page_count: Number(row.page_count || 0),
    features, created_at: row.created_at,
  };
};
export const handlePdfRecognitionApi = async (
  request: Request,
  db: PdfRecognitionDatabase,
  url: URL,
  profile: PdfRecognitionProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.id || !profile.organization_id || !ALLOWED_ROLES.has(profile.role)) return fail('FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  try {
    if (request.method === 'GET' && url.pathname === BASE) {
      const rows = await db.prepare(
        'SELECT id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at FROM pdf_document_recognition_samples WHERE organization_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 500',
      ).bind(profile.organization_id).all<SampleRow>();
      const items = rows.results.map(serialize);
      const documentType = url.searchParams.get('documentType');
      return json({ ok: true, items: documentType ? items.filter((item) => item.features.documentTypeCode === documentType || item.document_type === documentType) : items });
    }
    if (request.method === 'POST' && url.pathname === BASE) {
      if (!['owner', 'admin', 'broker', 'accountant', 'warehouse'].includes(profile.role)) return fail('SAMPLE_WRITE_FORBIDDEN', 403);
      const body = await parseBody(request);
      if (!body) return fail('INVALID_JSON_BODY', 400);
      const documentType = safeText(body.documentType, 120);
      const sampleName = safeText(body.sampleName, 180);
      const sourceFilename = safeText(body.sourceFilename, 180);
      const sourceMimeType = safeText(body.sourceMimeType, 80) || 'application/pdf';
      const sampleHash = safeText(body.sampleHash, 64);
      const pageCount = Number(body.pageCount);
      const features = cleanFeatures(body.features);
      if (!documentType || !sampleName || !sourceFilename || !sampleHash || !/^[a-f0-9]{64}$/i.test(sampleHash)
        || !Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 100
        || !features || features.pages.length !== pageCount) return fail('INVALID_SAMPLE_INPUT', 422);
      const existing = await db.prepare(
        'SELECT id FROM pdf_document_recognition_samples WHERE organization_id=? AND document_type=? AND sample_hash=? AND deleted_at IS NULL LIMIT 1',
      ).bind(profile.organization_id, documentType, sampleHash).first<{ id: string }>();
      const now = new Date().toISOString();
      const id = existing?.id || crypto.randomUUID();
      const featuresJson = JSON.stringify(features);
      if (existing) {
        await db.prepare(
          'UPDATE pdf_document_recognition_samples SET document_type=?,sample_name=?,source_filename=?,source_mime_type=?,page_count=?,features_json=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL',
        ).bind(documentType, sampleName, sourceFilename, sourceMimeType, pageCount, featuresJson, now, id, profile.organization_id).run();
      } else {
        await db.prepare(
          'INSERT INTO pdf_document_recognition_samples (id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)',
        ).bind(id, profile.organization_id, documentType, sampleName, sourceFilename, sourceMimeType, sampleHash,
          pageCount, featuresJson, profile.id, now, now).run();
      }
      return json({ ok: true, sample: { id, document_type: documentType, sample_name: sampleName,
        source_filename: sourceFilename, source_mime_type: sourceMimeType, sample_hash: sampleHash,
        page_count: pageCount, features, created_at: existing ? undefined : now }, reused: Boolean(existing) }, existing ? 200 : 201);
    }
    const match = url.pathname.match(/^\/api\/pdf-recognition\/samples\/([^/]+)$/);
    if (request.method === 'DELETE' && match) {
      const id = decodeURIComponent(match[1]);
      if (!id || id.length > 128) return fail('INVALID_SAMPLE_ID', 400);
      const row = await db.prepare('SELECT id FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? AND deleted_at IS NULL LIMIT 1')
        .bind(id, profile.organization_id).first<{ id: string }>();
      if (!row) return fail('SAMPLE_NOT_FOUND', 404);
      await db.prepare('UPDATE pdf_document_recognition_samples SET deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL')
        .bind(new Date().toISOString(), new Date().toISOString(), id, profile.organization_id).run();
      return json({ ok: true, deleted: true, softDeleted: true });
    }
    return fail('METHOD_NOT_ALLOWED', 405);
  } catch (error) {
    console.error('[PDF recognition D1 API]', error instanceof Error ? error.message : String(error));
    return fail('PDF_RECOGNITION_API_NOT_READY', 503);
  }
};
