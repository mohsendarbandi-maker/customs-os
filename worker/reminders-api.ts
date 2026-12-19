export interface RemindersD1Statement {
  bind(...values: unknown[]): RemindersD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface RemindersD1Database {
  prepare(sql: string): RemindersD1Statement;
  batch(statements: RemindersD1Statement[]): Promise<unknown[]>;
}
export interface RemindersD1Profile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
  full_name?: string;
}

type Row = Record<string, unknown>;
type ReminderInput = Record<string, unknown>;
const ROOT = '/api/reminders';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});
const fail = (error: string, status: number, extra: Row = {}) => json({ ok: false, error, ...extra }, status);
const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');
const isObject = (value: unknown): value is ReminderInput => typeof value === 'object' && value !== null && !Array.isArray(value);
const clean = (value: unknown, max = 5000): string | null =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max
    ? value.trim()
    : null;
const parseArray = <T>(value: unknown, fallback: T[] = []): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string' || !value) return fallback;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as T[] : fallback;
  } catch {
    return fallback;
  }
};
const jsonText = (value: unknown, max = 40): string => {
  if (!Array.isArray(value)) return '[]';
  return JSON.stringify(value.slice(0, max));
};
const asBool = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const parseRow = (row: Row) => ({
  ...row,
  is_system: asBool(row.is_system),
  all_day: asBool(row.all_day),
  alarm_offsets_min: parseArray<number>(row.alarm_offsets_min, [0]),
  tags: parseArray<string>(row.tags, []),
  snooze_count: Number(row.snooze_count ?? 0),
});
async function readObject(request: Request): Promise<ReminderInput | Response> {
  const raw = await request.text();
  if (raw.length > 32_000) return fail('BODY_TOO_LARGE', 413);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return isObject(parsed) ? parsed : fail('INVALID_BODY', 400);
  } catch {
    return fail('INVALID_JSON', 400);
  }
}
function canSee(row: Row, profile: RemindersD1Profile) {
  if (profile.role === 'owner' || profile.role === 'admin') return true;
  return row.visibility !== 'private' || row.created_by === profile.id || row.assignee_id === profile.id;
}
async function loadReminder(db: RemindersD1Database, id: string, profile: RemindersD1Profile, includeDeleted = false) {
  const deletedFilter = includeDeleted ? '' : ' AND deleted_at IS NULL';
  const row = await db.prepare(
    'SELECT * FROM operational_reminders WHERE id=? AND organization_id=?' + deletedFilter + ' LIMIT 1',
  ).bind(id, profile.organization_id).first<Row>();
  return row && canSee(row, profile) ? row : null;
}
function visibilityClause(profile: RemindersD1Profile) {
  return profile.role === 'owner' || profile.role === 'admin'
    ? { sql: '', values: [] as unknown[] }
    : { sql: ' AND (visibility<>\'private\' OR created_by=? OR assignee_id=?)', values: [profile.id, profile.id] };
}
function validKind(value: unknown) {
  return ['document', 'shipment', 'finance', 'other'].includes(String(value)) ? String(value) : 'other';
}
function validPriority(value: unknown) {
  return ['low', 'normal', 'high', 'urgent'].includes(String(value)) ? String(value) : 'normal';
}
async function ensureRelatedRecord(
  db: RemindersD1Database,
  table: 'shipments' | 'cases',
  id: string | null,
  organizationId: string,
) {
  if (!id) return true;
  return Boolean(await db.prepare(`SELECT id FROM ${table} WHERE id=? AND organization_id=? LIMIT 1`)
    .bind(id, organizationId).first<{ id: string }>());
}

async function listReminders(db: RemindersD1Database, url: URL, profile: RemindersD1Profile) {
  const params = url.searchParams;
  const filter = params.get('filter') || 'open';
  const limitRaw = Number(params.get('limit') || 100);
  const offsetRaw = Number(params.get('offset') || 0);
  const limit = Number.isSafeInteger(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 100;
  const offset = Number.isSafeInteger(offsetRaw) ? Math.max(0, offsetRaw) : 0;
  const clauses = ['organization_id=?', 'deleted_at IS NULL'];
  const values: unknown[] = [profile.organization_id];
  const visible = visibilityClause(profile);
  if (visible.sql) {
    clauses.push(visible.sql.slice(5));
    values.push(...visible.values);
  }
  const nowAt = clean(params.get('now'), 40) || now();
  const dayStart = clean(params.get('dayStart'), 40);
  const dayEnd = clean(params.get('dayEnd'), 40);
  if (filter === 'today') {
    if (!dayStart || !dayEnd) return fail('DAY_RANGE_REQUIRED', 422);
    clauses.push("status='open' AND due_at>=? AND due_at<?");
    values.push(dayStart, dayEnd);
  } else if (filter === 'scheduled') {
    clauses.push("status='open' AND due_at>?");
    values.push(nowAt);
  } else if (filter === 'overdue') {
    clauses.push("status='open' AND due_at IS NOT NULL AND due_at<?");
    values.push(nowAt);
  } else if (filter === 'done') {
    clauses.push("status='done'");
  } else if (filter === 'assigned') {
    clauses.push('assignee_id=? AND status=\'open\'');
    values.push(profile.id);
  } else if (filter === 'undated') {
    clauses.push("status='open' AND due_at IS NULL");
  } else if (filter === 'day') {
    if (!dayStart || !dayEnd) return fail('DAY_RANGE_REQUIRED', 422);
    clauses.push('due_at>=? AND due_at<?');
    values.push(dayStart, dayEnd);
  } else if (filter === 'open') {
    clauses.push("status='open'");
  } else if (filter !== 'all') {
    return fail('INVALID_FILTER', 422);
  }
  const kind = clean(params.get('kind'), 24);
  if (kind && kind !== 'all') {
    clauses.push('kind=?');
    values.push(validKind(kind));
  }
  const search = clean(params.get('search'), 160);
  if (search) {
    clauses.push('(title LIKE ? OR COALESCE(description,\'\') LIKE ? OR COALESCE(notes,\'\') LIKE ?)');
    const term = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    values.push(term, term, term);
  }
  const where = clauses.join(' AND ');
  try {
    const count = await db.prepare(`SELECT COUNT(*) AS count FROM operational_reminders WHERE ${where}`)
      .bind(...values).first<{ count: number }>();
    const rows = await db.prepare(
      `SELECT * FROM operational_reminders WHERE ${where}
       ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,due_at ASC,created_at DESC
       LIMIT ? OFFSET ?`,
    ).bind(...values, limit, offset).all<Row>();
    return json({ ok: true, rows: rows.results.map(parseRow), count: Number(count?.count ?? 0), limit, offset });
  } catch {
    return fail('REMINDERS_QUERY_FAILED', 503);
  }
}
async function overview(db: RemindersD1Database, url: URL, profile: RemindersD1Profile) {
  const dayStart = clean(url.searchParams.get('dayStart'), 40);
  const dayEnd = clean(url.searchParams.get('dayEnd'), 40);
  if (!dayStart || !dayEnd) return fail('DAY_RANGE_REQUIRED', 422);
  const visible = visibilityClause(profile);
  try {
    const row = await db.prepare(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS open_count,
        SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done_count,
        SUM(CASE WHEN status='open' AND due_at>=? AND due_at<? THEN 1 ELSE 0 END) AS today_count,
        SUM(CASE WHEN status='open' AND due_at IS NOT NULL AND due_at<? THEN 1 ELSE 0 END) AS overdue_count,
        SUM(CASE WHEN status='open' AND due_at>? THEN 1 ELSE 0 END) AS scheduled_count,
        SUM(CASE WHEN status='open' AND due_at IS NULL THEN 1 ELSE 0 END) AS undated_count
       FROM operational_reminders
       WHERE organization_id=? AND deleted_at IS NULL ${visible.sql}`,
    ).bind(dayStart, dayEnd, dayStart, dayEnd, profile.organization_id, ...visible.values).first<Row>();
    return json({ ok: true, overview: row ?? {} });
  } catch {
    return fail('REMINDERS_OVERVIEW_FAILED', 503);
  }
}
async function searchEntities(db: RemindersD1Database, url: URL, profile: RemindersD1Profile) {
  const q = clean(url.searchParams.get('q'), 100);
  if (!q || q.length < 2) return json({ ok: true, items: [] });
  const term = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
  const items: Row[] = [];
  try {
    const shipments = await db.prepare(
      'SELECT id,display_name,bill_of_lading_no,case_id FROM shipments WHERE organization_id=? AND (display_name LIKE ? OR bill_of_lading_no LIKE ?) ORDER BY created_at DESC LIMIT 6',
    ).bind(profile.organization_id, term, term).all<Row>();
    for (const row of shipments.results) items.push({
      type: 'shipments', id: row.id, label: row.display_name || row.bill_of_lading_no || 'محموله',
      caseId: row.case_id ?? null, shipmentId: row.id, billOfLadingNo: row.bill_of_lading_no ?? null,
    });
  } catch {}
  try {
    const cases = await db.prepare(
      'SELECT id,display_name,case_number,registration_order_no,proforma_no FROM cases WHERE organization_id=? AND (display_name LIKE ? OR case_number LIKE ? OR registration_order_no LIKE ? OR proforma_no LIKE ?) ORDER BY created_at DESC LIMIT 6',
    ).bind(profile.organization_id, term, term, term, term).all<Row>();
    for (const row of cases.results) items.push({
      type: 'cases', id: row.id, label: row.display_name || row.case_number || row.registration_order_no || 'پرونده',
      caseId: row.id, shipmentId: null,
    });
  } catch {}
  try {
    const clients = await db.prepare(
      'SELECT id,name,economic_code,national_id FROM clients WHERE organization_id=? AND (name LIKE ? OR economic_code LIKE ? OR national_id LIKE ?) ORDER BY name LIMIT 4',
    ).bind(profile.organization_id, term, term, term).all<Row>();
    for (const row of clients.results) items.push({
      type: 'clients', id: row.id, label: row.name || row.economic_code || 'مشتری',
      caseId: null, shipmentId: null,
    });
  } catch {}
  try {
    const customsDocs = await db.prepare(
      'SELECT id,display_name,original_name,document_number,case_id,shipment_id FROM customs_documents WHERE organization_id=? AND (display_name LIKE ? OR original_name LIKE ? OR document_number LIKE ?) ORDER BY created_at DESC LIMIT 4',
    ).bind(profile.organization_id, term, term, term).all<Row>();
    for (const row of customsDocs.results) items.push({
      type: 'customs_documents', id: row.id, label: row.display_name || row.original_name || row.document_number || 'سند گمرکی',
      caseId: row.case_id ?? null, shipmentId: row.shipment_id ?? null,
    });
  } catch {}
  try {
    const shipmentDocs = await db.prepare(
      'SELECT id,document_name,original_file_name,shipment_id FROM shipment_documents WHERE organization_id=? AND (document_name LIKE ? OR original_file_name LIKE ?) ORDER BY created_at DESC LIMIT 4',
    ).bind(profile.organization_id, term, term).all<Row>();
    for (const row of shipmentDocs.results) items.push({
      type: 'shipment_documents', id: row.id, label: row.document_name || row.original_file_name || 'سند محموله',
      caseId: null, shipmentId: row.shipment_id ?? null,
    });
  } catch {}
  try {
    const documents = await db.prepare(
      'SELECT id,file_name,doc_type,case_id FROM documents WHERE organization_id=? AND file_name LIKE ? ORDER BY created_at DESC LIMIT 4',
    ).bind(profile.organization_id, term).all<Row>();
    for (const row of documents.results) items.push({
      type: 'documents', id: row.id, label: row.file_name || row.doc_type || 'سند پرونده',
      caseId: row.case_id ?? null, shipmentId: null,
    });
  } catch {}
  try {
    const invoices = await db.prepare(
      'SELECT id,invoice_no,client_id FROM finance_invoices WHERE organization_id=? AND invoice_no LIKE ? ORDER BY created_at DESC LIMIT 4',
    ).bind(profile.organization_id, term).all<Row>();
    for (const row of invoices.results) items.push({
      type: 'finance_invoices', id: row.id, label: row.invoice_no ? 'فاکتور ' + row.invoice_no : 'فاکتور مالی',
      caseId: null, shipmentId: null,
    });
  } catch {}
  return json({ ok: true, items: items.slice(0, 15) });
}
async function assignees(db: RemindersD1Database, url: URL, profile: RemindersD1Profile) {
  const q = clean(url.searchParams.get('q'), 80);
  const rows = await db.prepare(
    "SELECT id,full_name,role FROM profiles WHERE organization_id=? AND is_active=1 AND role<>'client' AND (? IS NULL OR full_name LIKE ?) ORDER BY full_name LIMIT 50",
  ).bind(profile.organization_id, q, q ? '%' + q + '%' : null).all<Row>();
  return json({ ok: true, people: rows.results });
}
async function preferences(db: RemindersD1Database, request: Request, profile: RemindersD1Profile) {
  if (request.method === 'GET') {
    const row = await db.prepare('SELECT * FROM notification_preferences WHERE user_id=? LIMIT 1')
      .bind(profile.id).first<Row>();
    return json({
      ok: true,
      preferences: row ? {
        ...row,
        push_enabled: asBool(row.push_enabled),
        hide_content: asBool(row.hide_content),
        default_offsets: parseArray<number>(row.default_offsets, [0, 1440]),
      } : {
        user_id: profile.id, push_enabled: false, hide_content: false,
        quiet_start: '22:00:00', quiet_end: '07:00:00', morning_digest_time: null,
        default_offsets: [0, 1440], overdue_nag_minutes: 1440, timezone: 'Asia/Tehran',
      },
    });
  }
  if (request.method === 'PATCH' || request.method === 'PUT') {
    const body = await readObject(request);
    if (body instanceof Response) return body;
    const current = await db.prepare('SELECT * FROM notification_preferences WHERE user_id=? LIMIT 1')
      .bind(profile.id).first<Row>();
    const merged = {
      push_enabled: body.push_enabled === undefined ? asBool(current?.push_enabled) : asBool(body.push_enabled),
      hide_content: body.hide_content === undefined ? asBool(current?.hide_content) : asBool(body.hide_content),
      quiet_start: clean(body.quiet_start, 16) || (current?.quiet_start as string | undefined) || '22:00:00',
      quiet_end: clean(body.quiet_end, 16) || (current?.quiet_end as string | undefined) || '07:00:00',
      morning_digest_time: body.morning_digest_time === undefined ? current?.morning_digest_time ?? null : clean(body.morning_digest_time, 16),
      default_offsets: body.default_offsets === undefined ? jsonText(parseArray(current?.default_offsets, [0, 1440])) : jsonText(body.default_offsets),
      overdue_nag_minutes: Number(body.overdue_nag_minutes ?? current?.overdue_nag_minutes ?? 1440),
      timezone: clean(body.timezone, 80) || (current?.timezone as string | undefined) || 'Asia/Tehran',
    };
    await db.prepare(
      'INSERT INTO notification_preferences(user_id,push_enabled,quiet_start,quiet_end,morning_digest_time,default_offsets,overdue_nag_minutes,hide_content,timezone,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) ' +
      'ON CONFLICT(user_id) DO UPDATE SET push_enabled=excluded.push_enabled,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,morning_digest_time=excluded.morning_digest_time,default_offsets=excluded.default_offsets,overdue_nag_minutes=excluded.overdue_nag_minutes,hide_content=excluded.hide_content,timezone=excluded.timezone,updated_at=excluded.updated_at',
    ).bind(profile.id, merged.push_enabled ? 1 : 0, merged.quiet_start, merged.quiet_end, merged.morning_digest_time,
      merged.default_offsets, Math.min(10080, Math.max(1, merged.overdue_nag_minutes)), merged.hide_content ? 1 : 0,
      merged.timezone, now()).run();
    return json({ ok: true, preferences: { ...merged, user_id: profile.id } });
  }
  return fail('METHOD_NOT_ALLOWED', 405);
}
async function listChecklist(db: RemindersD1Database, reminderId: string, profile: RemindersD1Profile) {
  if (!await loadReminder(db, reminderId, profile)) return fail('REMINDER_NOT_FOUND', 404);
  const rows = await db.prepare(
    'SELECT id,title,is_done,position,created_at,updated_at FROM reminder_checklist_items WHERE reminder_id=? ORDER BY position,created_at',
  ).bind(reminderId).all<Row>();
  return json({ ok: true, items: rows.results.map(row => ({ ...row, is_done: asBool(row.is_done) })) });
}
async function checklistAction(
  request: Request, db: RemindersD1Database, reminderId: string, itemId: string | null,
  profile: RemindersD1Profile,
) {
  if (!await loadReminder(db, reminderId, profile)) return fail('REMINDER_NOT_FOUND', 404);
  if (request.method === 'GET' && !itemId) return listChecklist(db, reminderId, profile);
  if (request.method === 'POST' && !itemId) {
    const body = await readObject(request);
    if (body instanceof Response) return body;
    const title = clean(body.title, 300);
    if (!title) return fail('INVALID_CHECKLIST_TITLE', 422);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM reminder_checklist_items WHERE reminder_id=?')
      .bind(reminderId).first<{ n: number }>();
    const id = newId(), at = now();
    await db.prepare(
      'INSERT INTO reminder_checklist_items(id,reminder_id,title,is_done,position,created_at,updated_at) VALUES(?,?,?,0,?,?,?)',
    ).bind(id, reminderId, title, Number(count?.n ?? 0), at, at).run();
    return json({ ok: true, item: { id, title, is_done: false } }, 201);
  }
  if (itemId && request.method === 'PATCH') {
    const body = await readObject(request);
    if (body instanceof Response) return body;
    const isDone = body.is_done === undefined ? null : asBool(body.is_done);
    const title = clean(body.title, 300);
    if (isDone === null && !title) return fail('INVALID_CHECKLIST_UPDATE', 422);
    const sets: string[] = [], values: unknown[] = [];
    if (isDone !== null) { sets.push('is_done=?'); values.push(isDone ? 1 : 0); }
    if (title) { sets.push('title=?'); values.push(title); }
    sets.push('updated_at=?'); values.push(now());
    const result = await db.prepare(
      `UPDATE reminder_checklist_items SET ${sets.join(',')} WHERE id=? AND reminder_id=?`,
    ).bind(...values, itemId, reminderId).run();
    if (!result.meta?.changes) return fail('CHECKLIST_ITEM_NOT_FOUND', 404);
    return json({ ok: true });
  }
  if (itemId && request.method === 'DELETE') {
    const result = await db.prepare('DELETE FROM reminder_checklist_items WHERE id=? AND reminder_id=?')
      .bind(itemId, reminderId).run();
    if (!result.meta?.changes) return fail('CHECKLIST_ITEM_NOT_FOUND', 404);
    return json({ ok: true });
  }
  return fail('METHOD_NOT_ALLOWED', 405);
}
async function createReminder(request: Request, db: RemindersD1Database, profile: RemindersD1Profile) {
  const body = await readObject(request);
  if (body instanceof Response) return body;
  const title = clean(body.title, 300);
  if (!title) return fail('INVALID_TITLE', 422);
  const shipmentId = clean(body.shipment_id, 128);
  const caseId = clean(body.case_id, 128);
  const assigneeId = clean(body.assignee_id, 128);
  if (!await ensureRelatedRecord(db, 'shipments', shipmentId, profile.organization_id)) return fail('SHIPMENT_NOT_FOUND', 404);
  if (!await ensureRelatedRecord(db, 'cases', caseId, profile.organization_id)) return fail('CASE_NOT_FOUND', 404);
  if (assigneeId && !await db.prepare('SELECT id FROM profiles WHERE id=? AND organization_id=? AND is_active=1 LIMIT 1')
    .bind(assigneeId, profile.organization_id).first<{ id: string }>()) return fail('ASSIGNEE_NOT_FOUND', 404);
  const id = newId(), at = now();
  const dueAt = clean(body.due_at, 40);
  const reminder = {
    id, organization_id: profile.organization_id, case_id: caseId, shipment_id: shipmentId,
    title, description: clean(body.description, 4000), due_at: dueAt, priority: validPriority(body.priority),
    status: 'open', created_by: profile.id, completed_at: null, created_at: at, updated_at: at,
    due_precision: clean(body.due_precision, 24) || 'minute', source_key: clean(body.source_key, 128),
    is_system: body.is_system ? 1 : 0, kind: validKind(body.kind),
    entity_type: clean(body.entity_type, 40), entity_id: clean(body.entity_id, 128), assignee_id: assigneeId,
    visibility: body.visibility === 'team' ? 'team' : 'private', all_day: body.all_day ? 1 : 0,
    timezone: clean(body.timezone, 80) || 'Asia/Tehran', alarm_offsets_min: jsonText(body.alarm_offsets_min),
    recurrence_rule: clean(body.recurrence_rule, 300), recurrence_until: clean(body.recurrence_until, 40),
    series_id: clean(body.series_id, 128), occurrence_key: clean(body.occurrence_key, 128),
    snoozed_until: null, snooze_count: 0, tags: jsonText(body.tags), notes: clean(body.notes, 4000),
    client_uuid: clean(body.client_uuid, 64), deleted_at: null, completed_by: null,
  };
  await db.prepare(
    'INSERT INTO operational_reminders(id,organization_id,case_id,shipment_id,title,description,due_at,priority,status,created_by,completed_at,created_at,updated_at,due_precision,source_key,is_system,kind,entity_type,entity_id,assignee_id,visibility,all_day,timezone,alarm_offsets_min,recurrence_rule,recurrence_until,series_id,occurrence_key,snoozed_until,snooze_count,tags,notes,client_uuid,deleted_at,completed_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  ).bind(
    reminder.id, reminder.organization_id, reminder.case_id, reminder.shipment_id, reminder.title, reminder.description,
    reminder.due_at, reminder.priority, reminder.status, reminder.created_by, reminder.completed_at, reminder.created_at,
    reminder.updated_at, reminder.due_precision, reminder.source_key, reminder.is_system, reminder.kind, reminder.entity_type,
    reminder.entity_id, reminder.assignee_id, reminder.visibility, reminder.all_day, reminder.timezone, reminder.alarm_offsets_min,
    reminder.recurrence_rule, reminder.recurrence_until, reminder.series_id, reminder.occurrence_key, reminder.snoozed_until,
    reminder.snooze_count, reminder.tags, reminder.notes, reminder.client_uuid, reminder.deleted_at, reminder.completed_by,
  ).run();
  return json({ ok: true, reminder: parseRow(reminder) }, 201);
}
const UPDATE_FIELDS: Record<string, string> = {
  title: 'title', description: 'description', notes: 'notes', due_at: 'due_at', priority: 'priority', status: 'status',
  due_precision: 'due_precision', kind: 'kind', entity_type: 'entity_type', entity_id: 'entity_id',
  assignee_id: 'assignee_id', visibility: 'visibility', all_day: 'all_day', timezone: 'timezone',
  alarm_offsets_min: 'alarm_offsets_min', recurrence_rule: 'recurrence_rule', recurrence_until: 'recurrence_until',
  series_id: 'series_id', occurrence_key: 'occurrence_key', snoozed_until: 'snoozed_until',
  snooze_count: 'snooze_count', tags: 'tags', case_id: 'case_id', shipment_id: 'shipment_id', deleted_at: 'deleted_at',
};
async function updateReminder(request: Request, db: RemindersD1Database, id: string, profile: RemindersD1Profile) {
  const existing = await loadReminder(db, id, profile, true);
  if (!existing) return fail('REMINDER_NOT_FOUND', 404);
  if (profile.role !== 'owner' && profile.role !== 'admin' && existing.created_by !== profile.id && existing.assignee_id !== profile.id) {
    return fail('REMINDER_UPDATE_FORBIDDEN', 403);
  }
  const body = await readObject(request);
  if (body instanceof Response) return body;
  const fields: string[] = [], values: unknown[] = [];
  for (const [key, column] of Object.entries(UPDATE_FIELDS)) {
    if (!(key in body)) continue;
    let value = body[key];
    if (['all_day'].includes(key)) value = asBool(value) ? 1 : 0;
    if (key === 'priority') value = validPriority(value);
    if (key === 'kind') value = validKind(value);
    if (['tags', 'alarm_offsets_min'].includes(key)) value = jsonText(value);
    if (['title','description','notes','timezone','due_precision','recurrence_rule','recurrence_until','snoozed_until'].includes(key) && value !== null) {
      value = clean(value, key === 'title' ? 300 : 4000);
    }
    if (key === 'assignee_id' && value) {
      if (!await db.prepare('SELECT id FROM profiles WHERE id=? AND organization_id=? AND is_active=1 LIMIT 1')
        .bind(value, profile.organization_id).first<{ id: string }>()) return fail('ASSIGNEE_NOT_FOUND', 404);
    }
    if (key === 'shipment_id' && value && !await ensureRelatedRecord(db, 'shipments', String(value), profile.organization_id)) return fail('SHIPMENT_NOT_FOUND', 404);
    if (key === 'case_id' && value && !await ensureRelatedRecord(db, 'cases', String(value), profile.organization_id)) return fail('CASE_NOT_FOUND', 404);
    fields.push(column + '=?'); values.push(value);
  }
  if (!fields.length) return fail('EMPTY_UPDATE', 422);
  if (body.status === 'done') {
    fields.push('completed_at=?'); values.push(now());
    fields.push('completed_by=?'); values.push(profile.id);
  } else if (body.status === 'open') {
    fields.push('completed_at=NULL');
    fields.push('completed_by=NULL');
  }
  fields.push('updated_at=?'); values.push(now());
  const result = await db.prepare(
    `UPDATE operational_reminders SET ${fields.join(',')} WHERE id=? AND organization_id=? AND deleted_at IS NULL`,
  ).bind(...values, id, profile.organization_id).run();
  if (!result.meta?.changes) return fail('REMINDER_UPDATE_FAILED', 409);
  const saved = await loadReminder(db, id, profile);
  return json({ ok: true, reminder: saved ? parseRow(saved) : null });
}
async function completeReminder(request: Request, db: RemindersD1Database, id: string, profile: RemindersD1Profile) {
  const existing = await loadReminder(db, id, profile);
  if (!existing) return fail('REMINDER_NOT_FOUND', 404);
  const body = await readObject(request);
  if (body instanceof Response) return body;
  const at = now();
  const nextDueAt = clean(body.nextDueAt ?? body.next_due_at, 40);
  const nextId = nextDueAt && existing.recurrence_rule ? newId() : null;
  const statements: RemindersD1Statement[] = [
    db.prepare(
      "UPDATE operational_reminders SET status='done',completed_at=?,completed_by=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL",
    ).bind(at, profile.id, at, id, profile.organization_id),
  ];
  if (nextDueAt && nextId) {
    const values = [
      nextId, existing.organization_id, existing.case_id, existing.shipment_id, existing.title, existing.description,
      nextDueAt, existing.priority, 'open', existing.created_by || profile.id, null, at, at,
      existing.due_precision || 'minute', existing.source_key, existing.is_system ? 1 : 0, existing.kind, existing.entity_type,
      existing.entity_id, existing.assignee_id, existing.visibility, existing.all_day ? 1 : 0, existing.timezone,
      existing.alarm_offsets_min, existing.recurrence_rule, existing.recurrence_until, existing.series_id || id,
      nextDueAt, null, 0, existing.tags, existing.notes, null, null, null,
    ];
    statements.push(db.prepare(
      'INSERT INTO operational_reminders(id,organization_id,case_id,shipment_id,title,description,due_at,priority,status,created_by,completed_at,created_at,updated_at,due_precision,source_key,is_system,kind,entity_type,entity_id,assignee_id,visibility,all_day,timezone,alarm_offsets_min,recurrence_rule,recurrence_until,series_id,occurrence_key,snoozed_until,snooze_count,tags,notes,client_uuid,deleted_at,completed_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ).bind(...values));
  }
  await db.batch(statements);
  const completed = await loadReminder(db, id, profile);
  return json({
    ok: true,
    completed: true,
    reminder: completed ? parseRow(completed) : null,
    next_id: nextId,
    next_due_at: nextDueAt,
    next_exists: Boolean(nextId),
    nextReminderId: nextId,
    nextDueAt,
  });
}
const PUSH_DEVICE_COLUMNS =
  'id,endpoint,user_agent,platform,created_at,last_seen_at,last_success_at,is_active,failure_count';

function allowedPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowed =
      host === 'fcm.googleapis.com' ||
      host === 'push.apple.com' || host.endsWith('.push.apple.com') ||
      host === 'push.services.mozilla.com' || host.endsWith('.push.services.mozilla.com');
    return url.protocol === 'https:' && allowed && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

async function listPushSubscriptions(db: RemindersD1Database, profile: RemindersD1Profile) {
  if (profile.role === 'client') return fail('PUSH_NOT_AVAILABLE_FOR_CLIENT', 403);
  const rows = await db.prepare(
    'SELECT ' + PUSH_DEVICE_COLUMNS +
    ' FROM push_subscriptions WHERE organization_id=? AND user_id=? ORDER BY last_seen_at DESC,created_at DESC',
  ).bind(profile.organization_id, profile.id).all<Row>();
  return json({ ok: true, devices: rows.results.map(row => ({ ...row, is_active: asBool(row.is_active) })) });
}

async function createPushSubscription(
  request: Request,
  db: RemindersD1Database,
  profile: RemindersD1Profile,
) {
  if (profile.role === 'client') return fail('PUSH_NOT_AVAILABLE_FOR_CLIENT', 403);
  const body = await readObject(request);
  if (body instanceof Response) return body;

  const endpoint = clean(body.endpoint, 2048);
  const p256dh = clean(body.p256dh, 512);
  const auth = clean(body.auth, 512);
  if (!endpoint || !p256dh || !auth || !allowedPushEndpoint(endpoint)) {
    return fail('INVALID_PUSH_SUBSCRIPTION', 422);
  }

  const platformValue = clean(body.platform, 24) || 'web';
  const allowedPlatforms = new Set(['ios', 'android', 'desktop', 'windows', 'macos', 'linux', 'web']);
  if (!allowedPlatforms.has(platformValue)) return fail('INVALID_PUSH_PLATFORM', 422);
  const userAgent = clean(body.user_agent ?? request.headers.get('user-agent'), 500);
  const existing = await db.prepare(
    'SELECT id,user_id,organization_id FROM push_subscriptions WHERE endpoint=? LIMIT 1',
  ).bind(endpoint).first<{ id: string; user_id: string; organization_id: string }>();
  if (existing && (existing.user_id !== profile.id || existing.organization_id !== profile.organization_id)) {
    return fail('PUSH_ENDPOINT_ALREADY_REGISTERED', 409);
  }

  const at = now();
  if (!existing) {
    const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recent = await db.prepare(
      'SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id=? AND organization_id=? AND created_at>=?',
    ).bind(profile.id, profile.organization_id, cutoff).first<{ n: number }>();
    if (Number(recent?.n ?? 0) >= 20) return fail('PUSH_DEVICE_RATE_LIMIT', 429);
  }

  const id = existing?.id || newId();
  const saved = await db.prepare(
    'INSERT INTO push_subscriptions(' +
      'id,organization_id,user_id,endpoint,p256dh,auth,user_agent,platform,created_at,last_seen_at,failure_count,is_active' +
    ') VALUES(?,?,?,?,?,?,?,?,?,?,0,1) ' +
    'ON CONFLICT(endpoint) DO UPDATE SET ' +
      'organization_id=excluded.organization_id,user_id=excluded.user_id,p256dh=excluded.p256dh,' +
      'auth=excluded.auth,user_agent=excluded.user_agent,platform=excluded.platform,' +
      'last_seen_at=excluded.last_seen_at,failure_count=0,is_active=1 ' +
    'WHERE push_subscriptions.user_id=excluded.user_id AND push_subscriptions.organization_id=excluded.organization_id',
  ).bind(id, profile.organization_id, profile.id, endpoint, p256dh, auth, userAgent, platformValue, at, at).run();
  if (!saved.meta?.changes) return fail('PUSH_ENDPOINT_ALREADY_REGISTERED', 409);

  await db.prepare(
    'INSERT OR IGNORE INTO notification_preferences(user_id,push_enabled,overdue_nag_minutes,hide_content,timezone,updated_at) ' +
    "VALUES(?,0,1440,0,'Asia/Tehran',?)",
  ).bind(profile.id, at).run();

  const device = await db.prepare(
    'SELECT ' + PUSH_DEVICE_COLUMNS +
    ' FROM push_subscriptions WHERE endpoint=? AND organization_id=? AND user_id=? LIMIT 1',
  ).bind(endpoint, profile.organization_id, profile.id).first<Row>();
  return json({ ok: true, device: device ? { ...device, is_active: asBool(device.is_active) } : null }, existing ? 200 : 201);
}

async function disablePushSubscription(
  url: URL,
  db: RemindersD1Database,
  profile: RemindersD1Profile,
) {
  if (profile.role === 'client') return fail('PUSH_NOT_AVAILABLE_FOR_CLIENT', 403);
  const endpoint = clean(url.searchParams.get('endpoint'), 2048);
  if (!endpoint || !allowedPushEndpoint(endpoint)) return fail('INVALID_PUSH_ENDPOINT', 422);
  const result = await db.prepare(
    'UPDATE push_subscriptions SET is_active=0,last_seen_at=? ' +
    'WHERE endpoint=? AND organization_id=? AND user_id=? AND is_active<>0',
  ).bind(now(), endpoint, profile.organization_id, profile.id).run();
  if (!result.meta?.changes) {
    const owned = await db.prepare(
      'SELECT id FROM push_subscriptions WHERE endpoint=? AND organization_id=? AND user_id=? LIMIT 1',
    ).bind(endpoint, profile.organization_id, profile.id).first<{ id: string }>();
    return owned ? json({ ok: true, disabled: false }) : fail('PUSH_DEVICE_NOT_FOUND', 404);
  }
  return json({ ok: true, disabled: true });
}

export async function handleRemindersApi(
  request: Request,
  db: RemindersD1Database,
  url: URL,
  profile: RemindersD1Profile,
): Promise<Response> {
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  if (!profile.is_active || !profile.organization_id ||
    !['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'].includes(profile.role)) {
    return fail('FORBIDDEN', 403);
  }
  const path = url.pathname;
  if (path === ROOT + '/overview' && request.method === 'GET') return overview(db, url, profile);
  if (path === ROOT + '/calendar' && request.method === 'GET') {
    const start = clean(url.searchParams.get('start'), 40);
    const end = clean(url.searchParams.get('end'), 40);
    if (!start || !end) return fail('DATE_RANGE_REQUIRED', 422);
    const visible = visibilityClause(profile);
    const result = await db.prepare(
      `SELECT id,title,due_at,status,priority,kind,shipment_id,case_id FROM operational_reminders
       WHERE organization_id=? AND deleted_at IS NULL AND due_at>=? AND due_at<?
       ${visible.sql} ORDER BY due_at LIMIT 1000`,
    ).bind(profile.organization_id, start, end, ...visible.values).all<Row>();
    return json({ ok: true, rows: result.results });
  }
  if (path === ROOT + '/search-entities' && request.method === 'GET') return searchEntities(db, url, profile);
  if (path === ROOT + '/assignees' && request.method === 'GET') return assignees(db, url, profile);
  if (path === ROOT + '/preferences') return preferences(db, request, profile);
  if (path === ROOT + '/push-subscriptions') {
    if (request.method === 'GET') return listPushSubscriptions(db, profile);
    if (request.method === 'POST') return createPushSubscription(request, db, profile);
    if (request.method === 'DELETE') return disablePushSubscription(url, db, profile);
    return fail('METHOD_NOT_ALLOWED', 405);
  }

  const checklist = path.match(/^\/api\/reminders\/([^/]+)\/checklist(?:\/([^/]+))?$/);
  if (checklist) {
    let reminderId: string, itemId: string | null = null;
    try {
      reminderId = decodeURIComponent(checklist[1]);
      itemId = checklist[2] ? decodeURIComponent(checklist[2]) : null;
    } catch { return fail('INVALID_CHECKLIST_ID', 400); }
    return checklistAction(request, db, reminderId, itemId, profile);
  }

  const complete = path.match(/^\/api\/reminders\/([^/]+)\/complete$/);
  if (complete && request.method === 'POST') {
    let id: string; try { id = decodeURIComponent(complete[1]); } catch { return fail('INVALID_REMINDER_ID', 400); }
    return completeReminder(request, db, id, profile);
  }

  if (path === ROOT || path === ROOT + '/') {
    if (request.method === 'GET') return listReminders(db, url, profile);
    if (request.method === 'POST') return createReminder(request, db, profile);
    return fail('METHOD_NOT_ALLOWED', 405);
  }

  const item = path.match(/^\/api\/reminders\/([^/]+)$/);
  if (item) {
    let id: string; try { id = decodeURIComponent(item[1]); } catch { return fail('INVALID_REMINDER_ID', 400); }
    if (request.method === 'GET') {
      const row = await loadReminder(db, id, profile);
      return row ? json({ ok: true, reminder: parseRow(row) }) : fail('REMINDER_NOT_FOUND', 404);
    }
    if (request.method === 'PATCH' || request.method === 'PUT') return updateReminder(request, db, id, profile);
    if (request.method === 'DELETE') {
      const row = await loadReminder(db, id, profile);
      if (!row) return fail('REMINDER_NOT_FOUND', 404);
      await db.prepare('UPDATE operational_reminders SET deleted_at=?,updated_at=? WHERE id=? AND organization_id=?')
        .bind(now(), now(), id, profile.organization_id).run();
      return json({ ok: true });
    }
  }
  return fail('NOT_FOUND', 404);
}
