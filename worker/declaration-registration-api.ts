import { handleCustomsDeclarationWorkflowApi } from './customs-declaration-workflow-api';

export interface DeclarationRegistrationD1Statement {
  bind(...values: unknown[]): DeclarationRegistrationD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface DeclarationRegistrationD1Database {
  prepare(sql: string): DeclarationRegistrationD1Statement;
  batch(statements: DeclarationRegistrationD1Statement[]): Promise<unknown[]>;
}
export interface DeclarationRegistrationProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

type Row = Record<string, unknown>;
type JsonObject = Record<string, unknown>;
const PREFIX = '/api/declaration-registration';
const READ_ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const WRITE_ROLES = new Set(['owner', 'admin', 'broker']);
const PATHS = new Set(['green', 'yellow', 'red']);
const REGIMES = new Set([
  'import_definitive', 'export_definitive', 'temporary_export', 'import_temporary',
  'temporary_processing', 're_export', 'external_transit', 'internal_transit',
  're_import', 'cabotage', 'customs_warehouse', 'free_zone', 'other',
]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});
const fail = (error: string, status: number, extra: JsonObject = {}) =>
  json({ ok: false, error, ...extra }, status);
const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const clean = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= max ? text : null;
};
const normalizeDigits = (value: string) => Array.from(value.normalize('NFKC'), ch => {
  const code = ch.codePointAt(0) || 0;
  if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
  if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
  return ch;
}).join('');
const parseInteger = (value: unknown): number | null => {
  if (value == null || value === '') return null;
  const raw = normalizeDigits(String(value)).replace(/[٬,\s]/g, '');
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
};
const readBody = async (request: Request): Promise<JsonObject | Response> => {
  if (Number(request.headers.get('content-length') || 0) > 24 * 1024) return fail('REQUEST_TOO_LARGE', 413);
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 24 * 1024) return fail('REQUEST_TOO_LARGE', 413);
    const parsed: unknown = JSON.parse(raw);
    return isObject(parsed) ? parsed : fail('INVALID_JSON', 400);
  } catch { return fail('INVALID_JSON', 400); }
};
const parseRoute = (pathname: string): string | Response => {
  if (!pathname.startsWith(PREFIX + '/')) return fail('NOT_FOUND', 404);
  const parts = pathname.slice(PREFIX.length + 1).split('/');
  if (parts.length !== 1) return fail('NOT_FOUND', 404);
  try {
    const id = decodeURIComponent(parts[0]);
    return id && id.length <= 128 && !id.includes('/') ? id : fail('INVALID_SHIPMENT_ID', 400);
  } catch { return fail('INVALID_SHIPMENT_ID', 400); }
};
const parseJson = (value: unknown): JsonObject => {
  if (isObject(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isObject(parsed) ? parsed : {};
  } catch { return {}; }
};

const readShipment = (db: DeclarationRegistrationD1Database, shipmentId: string, organizationId: string) =>
  db.prepare(
    'SELECT id,organization_id,case_id,client_id,bill_of_lading_no,cargo_count,cargo_count_unit,' +
    'display_name,vessel_id,customs_office_id FROM shipments WHERE id=? AND organization_id=? LIMIT 1',
  ).bind(shipmentId, organizationId).first<Row>();
const readShipmentCustoms = (db: DeclarationRegistrationD1Database, shipmentId: string, organizationId: string) =>
  db.prepare(
    'SELECT customs_office_id,customs_regime FROM shipment_customs_data WHERE shipment_id=? AND organization_id=? LIMIT 1',
  ).bind(shipmentId, organizationId).first<Row>();
const readDeclaration = (db: DeclarationRegistrationD1Database, shipmentId: string, organizationId: string) =>
  db.prepare(
    'SELECT id,shipment_id,kottaj_number,declaration_date,customs_path,payment_reference,' +
    'total_duties_irr,declaration_file_name,declaration_file_manager_file_id,customs_office_id,customs_regime,created_at ' +
    'FROM customs_declarations WHERE shipment_id=? AND organization_id=? ' +
    'ORDER BY created_at DESC,id DESC LIMIT 1',
  ).bind(shipmentId, organizationId).first<Row>();

const readPage = async (
  db: DeclarationRegistrationD1Database,
  shipmentId: string,
  organizationId: string,
) => {
  const shipment = await readShipment(db, shipmentId, organizationId);
  if (!shipment) return fail('SHIPMENT_NOT_FOUND', 404);
  const [customs, declaration] = await Promise.all([
    readShipmentCustoms(db, shipmentId, organizationId),
    readDeclaration(db, shipmentId, organizationId),
  ]);
  const officeId = String(declaration?.customs_office_id || customs?.customs_office_id || shipment.customs_office_id || '');
  const regime = String(declaration?.customs_regime || customs?.customs_regime || '');
  let officeSummary = '';
  if (officeId) {
    const office = await db.prepare(
      'SELECT code,name,city FROM customs_offices WHERE id=? LIMIT 1',
    ).bind(officeId).first<Row>();
    if (office) officeSummary = [office.code, office.name].filter(Boolean).join(' · ') +
      (office.city ? ' — ' + String(office.city) : '');
    else officeSummary = 'گمرک ثبت‌شده';
  }

  let evaluatorNumber = '';
  if (declaration?.id) {
    const workflow = await db.prepare(
      'SELECT evaluation_state FROM customs_declaration_workflow WHERE declaration_id=? AND organization_id=? LIMIT 1',
    ).bind(declaration.id, organizationId).first<{ evaluation_state: string }>();
    evaluatorNumber = String(parseJson(workflow?.evaluation_state).evaluator_number || '');
  }
  return json({ ok: true, shipment, declaration: declaration || null, officeSummary, customsRegime: regime, evaluatorNumber });
};

const saveDeclaration = async (
  request: Request,
  db: DeclarationRegistrationD1Database,
  url: URL,
  shipmentId: string,
  profile: DeclarationRegistrationProfile,
) => {
  const body = await readBody(request);
  if (body instanceof Response) return body;

  const kottajNumber = clean(body.kottajNumber, 100);
  if (!kottajNumber) return fail('KOTTAJ_REQUIRED', 422);
  const customsPath = typeof body.customsPath === 'string' ? body.customsPath.trim().toLowerCase() : '';
  if (!PATHS.has(customsPath)) return fail('INVALID_CUSTOMS_PATH', 422);
  const dateValue = typeof body.declarationDate === 'string' ? body.declarationDate.trim() : '';
  const declarationDate = new Date(dateValue);
  if (!dateValue || Number.isNaN(declarationDate.getTime())) return fail('INVALID_DECLARATION_DATE', 422);
  const paymentReference = body.paymentReference == null || body.paymentReference === ''
    ? null : clean(body.paymentReference, 120);
  if (body.paymentReference != null && body.paymentReference !== '' && !paymentReference) {
    return fail('INVALID_PAYMENT_REFERENCE', 422);
  }
  const totalDuties = body.totalDutiesIrr == null || body.totalDutiesIrr === ''
    ? null : parseInteger(body.totalDutiesIrr);
  if (body.totalDutiesIrr != null && body.totalDutiesIrr !== '' && totalDuties === null) {
    return fail('INVALID_TOTAL_DUTIES', 422);
  }
  const evaluatorNumber = body.evaluatorNumber == null ? '' : clean(body.evaluatorNumber, 80);
  if (body.evaluatorNumber != null && body.evaluatorNumber !== '' && evaluatorNumber === null) {
    return fail('INVALID_EVALUATOR_NUMBER', 422);
  }

  const shipment = await readShipment(db, shipmentId, profile.organization_id);
  if (!shipment) return fail('SHIPMENT_NOT_FOUND', 404);
  const customs = await readShipmentCustoms(db, shipmentId, profile.organization_id);
  if (!customs?.customs_office_id) return fail('CUSTOMS_OFFICE_REQUIRED', 409);
  const regime = String(customs.customs_regime || '');
  if (!regime || !REGIMES.has(regime)) return fail('CUSTOMS_REGIME_REQUIRED', 409);

  const existing = await readDeclaration(db, shipmentId, profile.organization_id);
  const duplicate = await db.prepare(
    'SELECT id,shipment_id FROM customs_declarations WHERE organization_id=? ' +
    'AND lower(trim(kottaj_number))=lower(trim(?)) LIMIT 1',
  ).bind(profile.organization_id, kottajNumber).first<{ id: string; shipment_id: string | null }>();
  if (duplicate && duplicate.id !== existing?.id) return fail('KOTTAJ_ALREADY_EXISTS', 409);

  const now = new Date().toISOString();
  const declarationId = existing?.id ? String(existing.id) : crypto.randomUUID();
  try {
    if (existing?.id) {
      const result = await db.prepare(
        'UPDATE customs_declarations SET customs_office_id=?,customs_regime=?,kottaj_number=?,' +
        'declaration_date=?,customs_path=?,payment_reference=?,total_duties_irr=?,updated_at=? ' +
        'WHERE id=? AND shipment_id=? AND organization_id=?',
      ).bind(
        customs.customs_office_id, regime, kottajNumber, declarationDate.toISOString(),
        customsPath, paymentReference, totalDuties, now, declarationId, shipmentId, profile.organization_id,
      ).run();
      if (Number(result.meta?.changes || 0) !== 1) return fail('DECLARATION_SAVE_CONFLICT', 409);
    } else {
      await db.prepare(
        'INSERT INTO customs_declarations ' +
        '(id,organization_id,case_id,shipment_id,customs_office_id,customs_regime,kottaj_number,' +
        'declaration_date,customs_path,payment_reference,total_duties_irr,workflow_stage,created_at,updated_at) ' +
        'VALUES (?,?,NULL,?,?,?,?,?,?,?,?,?,?,?)',
      ).bind(
        declarationId, profile.organization_id, shipmentId, customs.customs_office_id, regime,
        kottajNumber, declarationDate.toISOString(), customsPath, paymentReference, totalDuties, 4, now, now,
      ).run();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/unique|constraint/i.test(message)) return fail('KOTTAJ_ALREADY_EXISTS', 409);
    return fail('DECLARATION_SAVE_FAILED', 503);
  }

  let evaluatorSaved: boolean | null = null;
  if (evaluatorNumber) {
    const workflowUrl = new URL('/api/customs-declaration-workflows/' + encodeURIComponent(declarationId), url.origin);
    const workflowRequest = new Request(workflowUrl.toString(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: url.origin, 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ evaluatorNumber }),
    });
    try {
      const workflowResponse = await handleCustomsDeclarationWorkflowApi(
        workflowRequest,
        db,
        workflowUrl,
        profile,
      );
      const workflowBody = await workflowResponse.json() as { ok?: boolean };
      evaluatorSaved = workflowResponse.ok && workflowBody.ok === true;
    } catch { evaluatorSaved = false; }
  }

  const saved = await readDeclaration(db, shipmentId, profile.organization_id);
  if (!saved) return fail('DECLARATION_SAVE_NOT_CONFIRMED', 503);
  return json({
    ok: true,
    declaration: saved,
    evaluatorSaved,
    warning: evaluatorSaved === false ? 'EVALUATOR_SAVE_FAILED' : null,
  });
};

const attachDeclarationFile = async (
  db: DeclarationRegistrationD1Database,
  shipmentId: string,
  profile: DeclarationRegistrationProfile,
  body: JsonObject,
) => {
  const fileId = clean(body.fileManagerFileId, 128);
  if (!fileId) return fail('FILE_MANAGER_FILE_REQUIRED', 422);
  const shipment = await readShipment(db, shipmentId, profile.organization_id);
  if (!shipment) return fail('SHIPMENT_NOT_FOUND', 404);
  const declaration = await readDeclaration(db, shipmentId, profile.organization_id);
  if (!declaration?.id) return fail('DECLARATION_NOT_FOUND', 404);

  const file = await db.prepare(
    'SELECT id,folder_id,shipment_id,client_id,file_asset_id,original_name,mime_type,is_archived ' +
    'FROM file_manager_files WHERE id=? AND organization_id=? LIMIT 1',
  ).bind(fileId, profile.organization_id).first<Row>();
  if (!file || Number(file.is_archived || 0) !== 0 || !file.file_asset_id) {
    return fail('DECLARATION_FILE_NOT_AVAILABLE', 404);
  }
  const originalName = String(file.original_name || '').trim();
  const mimeType = String(file.mime_type || '').toLowerCase();
  const supported = mimeType === 'application/pdf' || mimeType === 'image/jpeg' || mimeType === 'image/png' ||
    /\.(pdf|jpe?g|png)$/i.test(originalName);
  if (!originalName || !supported) return fail('UNSUPPORTED_DECLARATION_FILE', 422);

  const fileShipmentId = typeof file.shipment_id === 'string' ? file.shipment_id : null;
  if (fileShipmentId !== shipmentId) {
    if (fileShipmentId !== null) return fail('DECLARATION_FILE_SCOPE_MISMATCH', 409);
    let shipmentClientId = typeof shipment.client_id === 'string' ? shipment.client_id : null;
    if (!shipmentClientId && shipment.case_id) {
      const caseRow = await db.prepare(
        'SELECT client_id FROM cases WHERE id=? AND organization_id=? LIMIT 1',
      ).bind(shipment.case_id, profile.organization_id).first<Row>();
      shipmentClientId = typeof caseRow?.client_id === 'string' ? caseRow.client_id : null;
    }
    if (!shipmentClientId || file.client_id !== shipmentClientId) {
      return fail('DECLARATION_FILE_SCOPE_MISMATCH', 409);
    }
  }

  const now = new Date().toISOString();
  const storagePath = 'telegram://' + String(file.file_asset_id);
  try {
    const updated = await db.prepare(
      'UPDATE customs_declarations SET declaration_file_manager_file_id=?,declaration_file_name=?,' +
      'declaration_file_path=?,declaration_file_uploaded_at=?,updated_at=? ' +
      'WHERE id=? AND shipment_id=? AND organization_id=?',
    ).bind(
      fileId, originalName, storagePath, now, now, declaration.id, shipmentId, profile.organization_id,
    ).run();
    if (Number(updated.meta?.changes || 0) !== 1) return fail('DECLARATION_FILE_LINK_CONFLICT', 409);
    const saved = await readDeclaration(db, shipmentId, profile.organization_id);
    if (!saved) return fail('DECLARATION_FILE_LINK_NOT_CONFIRMED', 503);
    return json({ ok: true, declaration: saved });
  } catch {
    return fail('DECLARATION_FILE_LINK_FAILED', 503);
  }
};

export const handleDeclarationRegistrationApi = async (
  request: Request,
  db: DeclarationRegistrationD1Database,
  url: URL,
  profile: DeclarationRegistrationProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.id || !profile.organization_id || !READ_ROLES.has(profile.role)) {
    return fail('FORBIDDEN', 403);
  }
  const fileSuffix = '/file';
  if (url.pathname.startsWith(PREFIX + '/') && url.pathname.endsWith(fileSuffix)) {
    const rawId = url.pathname.slice(PREFIX.length + 1, -fileSuffix.length);
    let shipmentId = '';
    try { shipmentId = decodeURIComponent(rawId); } catch { return fail('INVALID_SHIPMENT_ID', 400); }
    if (!shipmentId || shipmentId.length > 128 || shipmentId.includes('/')) return fail('INVALID_SHIPMENT_ID', 400);
    if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405, { allowed: ['POST'] });
    if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
    if (!WRITE_ROLES.has(profile.role)) return fail('FORBIDDEN', 403);
    const body = await readBody(request);
    if (body instanceof Response) return body;
    return attachDeclarationFile(db, shipmentId, profile, body);
  }
  const shipmentId = parseRoute(url.pathname);
  if (shipmentId instanceof Response) return shipmentId;
  if (request.method === 'GET') return readPage(db, shipmentId, profile.organization_id);
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405, { allowed: ['GET', 'POST'] });
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (!WRITE_ROLES.has(profile.role)) return fail('FORBIDDEN', 403);
  return saveDeclaration(request, db, url, shipmentId, profile);
};
