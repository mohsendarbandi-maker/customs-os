export interface CustomsOfficesStatement {
  bind(...values: unknown[]): CustomsOfficesStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface CustomsOfficesDatabase {
  prepare(sql: string): CustomsOfficesStatement;
  batch(statements: CustomsOfficesStatement[]): Promise<unknown[]>;
}

export interface CustomsOfficesProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

export interface CustomsOffice {
  id: string;
  organization_id: string | null;
  code: string;
  name: string;
  city: string;
  is_active: boolean;
  created_at: string;
}

const COLUMNS = 'id, organization_id, code, name, city, is_active, created_at';
const COLLECTION = '/api/customs-offices';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' },
});
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => json({ ok: false, error, ...extra }, status);
const normalizeDigits = (value: string) => Array.from(value.normalize('NFKC'), (character) => {
  const point = character.codePointAt(0) ?? 0;
  if (point >= 0x06f0 && point <= 0x06f9) return String(point - 0x06f0);
  if (point >= 0x0660 && point <= 0x0669) return String(point - 0x0660);
  return character;
}).join('');
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const canRead = (profile: CustomsOfficesProfile) =>
  profile.is_active && !!profile.id && !!profile.organization_id &&
  ['owner', 'admin', 'broker', 'warehouse', 'accountant', 'client'].includes(profile.role);

const parseInput = async (request: Request): Promise<{ code: string; name: string; city: string; is_active: boolean } | Response> => {
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 8192) return fail('REQUEST_TOO_LARGE', 413);
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('INVALID_CUSTOMS_OFFICE_INPUT', 422);
    const code = normalizeDigits(typeof raw.code === 'string' ? raw.code : '').trim();
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const city = typeof raw.city === 'string' ? raw.city.trim() : '';
    const is_active = typeof raw.is_active === 'boolean' ? raw.is_active : true;
    if (!code || code.length > 32 || !name || name.length > 200 || !city || city.length > 120) {
      return fail('INVALID_CUSTOMS_OFFICE_INPUT', 422);
    }
    return { code, name, city, is_active };
  } catch {
    return fail('INVALID_JSON', 400);
  }
};

const getOffice = async (db: CustomsOfficesDatabase, id: string, organizationId: string): Promise<CustomsOffice | null> => {
  const row = await db.prepare('SELECT ' + COLUMNS + ' FROM customs_offices WHERE id = ? AND (organization_id IS NULL OR organization_id = ?) LIMIT 1')
    .bind(id, organizationId).first<CustomsOffice>();
  return row ? { ...row, is_active: Number(row.is_active) === 1 } : null;
};

const audit = (
  db: CustomsOfficesDatabase,
  request: Request,
  profile: CustomsOfficesProfile,
  action: 'create' | 'update' | 'delete',
  id: string,
  before: CustomsOffice | null,
  after: CustomsOffice | null,
  now: string,
) => db.prepare(
  'INSERT INTO customs_os_audit_events (id, organization_id, actor_user_id, action, entity_type, entity_id, before_json, after_json, request_id, created_at) ' +
  'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0',
).bind(
  crypto.randomUUID(), profile.organization_id, profile.id, action, 'customs_office', id,
  before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
  request.headers.get('cf-ray') || crypto.randomUUID(), now,
);

const routeId = (pathname: string): string | null | Response => {
  if (pathname === COLLECTION) return null;
  if (!pathname.startsWith(COLLECTION + '/')) return fail('NOT_FOUND', 404);
  const raw = pathname.slice(COLLECTION.length + 1);
  try {
    const id = decodeURIComponent(raw);
    return id && !id.includes('/') && id.length <= 128 ? id : fail('INVALID_CUSTOMS_OFFICE_ID', 400);
  } catch {
    return fail('INVALID_CUSTOMS_OFFICE_ID', 400);
  }
};

const getReferences = (db: CustomsOfficesDatabase, id: string) =>
  db.prepare(
    'SELECT ' +
    '(SELECT COUNT(*) FROM shipments WHERE customs_office_id = ?) AS shipments, ' +
    '(SELECT COUNT(*) FROM shipment_customs_data WHERE customs_office_id = ?) AS shipment_customs_data, ' +
    '(SELECT COUNT(*) FROM customs_declarations WHERE customs_office_id = ?) AS customs_declarations, ' +
    '(SELECT COUNT(*) FROM cases WHERE customs_office_id = ?) AS cases, ' +
    '(SELECT COUNT(*) FROM file_manager_folders WHERE customs_office_id = ?) AS file_manager_folders',
  ).bind(id, id, id, id, id).first<Record<string, number>>();

export const handleCustomsOfficesApi = async (
  request: Request,
  db: CustomsOfficesDatabase,
  url: URL,
  profile: CustomsOfficesProfile,
): Promise<Response> => {
  if (!canRead(profile)) return fail('FORBIDDEN', 403);
  const id = routeId(url.pathname);
  if (id instanceof Response) return id;

  if (request.method === 'GET' && id === null) {
    try {
      const rows = await db.prepare(
        'SELECT ' + COLUMNS + ' FROM customs_offices WHERE organization_id IS NULL OR organization_id = ? ORDER BY name COLLATE NOCASE, code',
      ).bind(profile.organization_id).all<CustomsOffice>();
      return json({ ok: true, items: rows.results.map((row) => ({ ...row, is_active: Number(row.is_active) === 1 })) });
    } catch {
      return fail('CUSTOMS_OFFICES_NOT_READY', 503);
    }
  }

  if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) return fail('METHOD_NOT_ALLOWED', 405);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (profile.role !== 'owner') return fail('FORBIDDEN', 403);

  if (request.method === 'POST') {
    if (id !== null) return fail('NOT_FOUND', 404);
    const input = await parseInput(request);
    if (input instanceof Response) return input;
    const duplicate = await db.prepare('SELECT id FROM customs_offices WHERE code = ? LIMIT 1').bind(input.code).first();
    if (duplicate) return fail('CUSTOMS_OFFICE_CODE_EXISTS', 409);
    const now = new Date().toISOString();
    const officeId = crypto.randomUUID();
    const office: CustomsOffice = { id: officeId, organization_id: null, ...input, created_at: now };
    try {
      await db.batch([
        db.prepare(
          'INSERT INTO customs_offices (id, organization_id, code, name, city, is_active, created_at, file_manager_search_text) VALUES (?, NULL, ?, ?, ?, ?, ?, ?)',
        ).bind(officeId, input.code, input.name, input.city, input.is_active ? 1 : 0, now, JSON.stringify(office)),
        audit(db, request, profile, 'create', officeId, null, office, now),
      ]);
      return json({ ok: true, office }, 201);
    } catch {
      return fail('CUSTOMS_OFFICE_CREATE_FAILED', 500);
    }
  }

  if (!id) return fail('CUSTOMS_OFFICE_ID_REQUIRED', 400);
  let before: CustomsOffice | null;
  try {
    before = await getOffice(db, id, profile.organization_id);
  } catch {
    return fail('CUSTOMS_OFFICES_NOT_READY', 503);
  }
  if (!before) return fail('CUSTOMS_OFFICE_NOT_FOUND', 404);

  if (request.method === 'PATCH') {
    const input = await parseInput(request);
    if (input instanceof Response) return input;
    const duplicate = await db.prepare('SELECT id FROM customs_offices WHERE code = ? AND id <> ? LIMIT 1').bind(input.code, id).first();
    if (duplicate) return fail('CUSTOMS_OFFICE_CODE_EXISTS', 409);
    const now = new Date().toISOString();
    const after: CustomsOffice = { ...before, ...input };
    try {
      await db.batch([
        db.prepare(
          'UPDATE customs_offices SET code = ?, name = ?, city = ?, is_active = ?, file_manager_search_text = ? WHERE id = ? AND (organization_id IS NULL OR organization_id = ?)',
        ).bind(input.code, input.name, input.city, input.is_active ? 1 : 0, JSON.stringify(after), id, profile.organization_id),
        audit(db, request, profile, 'update', id, before, { ...after, created_at: before.created_at }, now),
      ]);
      const saved = await getOffice(db, id, profile.organization_id);
      return saved ? json({ ok: true, office: saved }) : fail('CUSTOMS_OFFICE_NOT_FOUND', 404);
    } catch {
      return fail('CUSTOMS_OFFICE_UPDATE_FAILED', 500);
    }
  }

  try {
    const references = await getReferences(db, id);
    if (!references) return fail('CUSTOMS_OFFICE_REFERENCES_UNAVAILABLE', 503);
    const total = Object.values(references).reduce((sum, value) => sum + Number(value || 0), 0);
    if (total > 0) return fail('CUSTOMS_OFFICE_IN_USE', 409, { references });
    const now = new Date().toISOString();
    await db.batch([
      db.prepare(
        'DELETE FROM customs_offices WHERE id = ? AND (organization_id IS NULL OR organization_id = ?) ' +
        'AND NOT EXISTS (SELECT 1 FROM shipments WHERE customs_office_id = ?) ' +
        'AND NOT EXISTS (SELECT 1 FROM shipment_customs_data WHERE customs_office_id = ?) ' +
        'AND NOT EXISTS (SELECT 1 FROM customs_declarations WHERE customs_office_id = ?) ' +
        'AND NOT EXISTS (SELECT 1 FROM cases WHERE customs_office_id = ?) ' +
        'AND NOT EXISTS (SELECT 1 FROM file_manager_folders WHERE customs_office_id = ?)',
      ).bind(id, profile.organization_id, id, id, id, id, id),
      audit(db, request, profile, 'delete', id, before, null, now),
    ]);
    const remaining = await getOffice(db, id, profile.organization_id);
    if (remaining) {
      const currentReferences = await getReferences(db, id);
      return fail('CUSTOMS_OFFICE_IN_USE', 409, { references: currentReferences || {} });
    }
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store, private' } });
  } catch {
    return fail('CUSTOMS_OFFICE_DELETE_FAILED', 500);
  }
};
