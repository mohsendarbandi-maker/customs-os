export interface MaritimeReadStatement {
  bind(...values: unknown[]): MaritimeReadStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run?(): Promise<{ meta?: { changes?: number } }>;
}

export interface MaritimeReadDatabase {
  prepare(sql: string): MaritimeReadStatement;
}

export interface MaritimeReadProfile {
  id?: string;
  organization_id: string;
  role?: string;
  is_active?: boolean;
}

const json = (body: unknown, status = 200): Response => Response.json(body, {
  status,
  headers: {
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
  },
});

const nullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeVessel = (row: Record<string, unknown>) => ({
  ...row,
  last_latitude: nullableNumber(row.last_latitude),
  last_longitude: nullableNumber(row.last_longitude),
  last_speed_knots: nullableNumber(row.last_speed_knots),
  last_course_deg: nullableNumber(row.last_course_deg),
});

const VESSELS_SQL =
  'SELECT id, name, imo_number, mmsi_number, flag_code, shipping_line_id, ' +
  'last_latitude, last_longitude, last_position_at, last_position_source, ' +
  'last_speed_knots, last_course_deg FROM vessels ' +
  'WHERE organization_id = ? ORDER BY name LIMIT 200';

const SHIPMENTS_SQL =
  'SELECT id, vessel_id, client_id, shipping_line, bill_of_lading_no, bill_of_lading_year, ' +
  'voyage_no, current_status, current_location, origin_port, destination_port, cargo_count, ' +
  'cargo_count_unit, net_weight_kg, gross_weight_kg, tally_no, release_invoice_no, ' +
  'release_invoice_date, release_status, electronic_release_no, eta_destination, etd_origin, ' +
  'actual_departure_at, actual_arrival_at, actual_loading_start_at, actual_loading_end_at, ' +
  'actual_discharge_start_at, actual_discharge_end_at, created_at ' +
  'FROM shipments WHERE organization_id = ? ORDER BY created_at DESC LIMIT 200';

const SHIPMENTS_FOR_MARITIME_SQL =
  'SELECT id, vessel_id, shipping_line, bill_of_lading_no, current_status, ' +
  'origin_port, destination_port, created_at FROM shipments ' +
  'WHERE organization_id = ? ORDER BY created_at DESC LIMIT 100';

const SHIPPING_LINES_SQL =
  'SELECT id, name, name_fa FROM shipping_lines ' +
  'WHERE organization_id = ? ORDER BY name LIMIT 200';

const CONTACTS_SQL =
  'SELECT id, shipping_line_id, full_name, role_title, phone, whatsapp, email, notes, is_primary ' +
  'FROM shipping_line_contacts WHERE organization_id = ? ORDER BY is_primary DESC, full_name LIMIT 500';

const TRACKING_EVENTS_SQL =
  'SELECT id, shipment_id, event_code, time_type, event_time, location, notes, source, created_by, created_at ' +
  'FROM shipment_tracking_events WHERE organization_id = ? ORDER BY event_time DESC LIMIT 500';

const writeJson = (body: unknown, status = 200) => json(body, status);
const readBody = async (request: Request): Promise<Record<string, unknown> | null> => {
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 16 * 1024) return null;
    const value = JSON.parse(raw) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
};
const cleanText = (value: unknown, max = 200) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const runStatement = async (statement: MaritimeReadStatement) => {
  if (!statement.run) throw new Error('D1_WRITE_UNAVAILABLE');
  return statement.run();
};
const runBatch = async (db: MaritimeReadDatabase, statements: MaritimeReadStatement[]) => {
  const batch = (db as unknown as {
    batch?: (items: MaritimeReadStatement[]) => Promise<unknown[]>;
  }).batch;
  if (batch) return batch.call(db, statements);
  for (const statement of statements) await runStatement(statement);
  return [];
};
const MARITIME_STATUSES = new Set([
  'draft','booking_confirmed','loading','loaded','departed','in_transit',
  'approaching_destination','anchorage','berthing','discharging','discharged',
  'completed','delayed','cancelled',
]);
const canWriteMaritime = (profile: MaritimeReadProfile) =>
  profile.is_active !== false && ['owner', 'admin', 'broker'].includes(profile.role || '');
const writeMaritime = async (
  request: Request,
  db: MaritimeReadDatabase,
  url: URL,
  profile: MaritimeReadProfile,
): Promise<Response> => {
  if (!canWriteMaritime(profile)) return writeJson({ ok: false, error: 'FORBIDDEN' }, 403);
  const body = await readBody(request);
  if (!body) return writeJson({ ok: false, error: 'INVALID_JSON_BODY' }, 400);
  const now = new Date().toISOString();
  const path = url.pathname;
  const lineMatch = path.match(/^\/api\/maritime\/shipping-lines\/([^/]+)$/);
  const contactMatch = path.match(/^\/api\/maritime\/contacts\/([^/]+)$/);
  const vesselMatch = path.match(/^\/api\/maritime\/vessels\/([^/]+)$/);
  try {
    if (path === '/api/maritime/shipping-lines' && request.method === 'POST') {
      const name = cleanText(body.name);
      const nameFa = cleanText(body.name_fa);
      if (!name) return writeJson({ ok: false, error: 'SHIPPING_LINE_NAME_REQUIRED' }, 422);
      const id = crypto.randomUUID();
      await runStatement(db.prepare(
        'INSERT INTO shipping_lines (id,organization_id,name,name_fa,created_at,updated_at) VALUES (?,?,?,?,?,?)',
      ).bind(id, profile.organization_id, name, nameFa, now, now));
      return writeJson({ ok: true, line: { id, name, name_fa: nameFa } }, 201);
    }
    if (lineMatch && request.method === 'PATCH') {
      const id = decodeURIComponent(lineMatch[1]);
      const name = cleanText(body.name);
      const nameFa = cleanText(body.name_fa);
      if (!name) return writeJson({ ok: false, error: 'SHIPPING_LINE_NAME_REQUIRED' }, 422);
      const result = await runStatement(db.prepare(
        'UPDATE shipping_lines SET name=?,name_fa=?,updated_at=? WHERE id=? AND organization_id=?',
      ).bind(name, nameFa, now, id, profile.organization_id));
      if (!result.meta?.changes) return writeJson({ ok: false, error: 'SHIPPING_LINE_NOT_FOUND' }, 404);
      return writeJson({ ok: true, line: { id, name, name_fa: nameFa } });
    }
    if (path === '/api/maritime/vessels' && request.method === 'POST') {
      const name = cleanText(body.name);
      const imo = cleanText(body.imo_number, 7);
      const flagCode = cleanText(body.flag_code, 2)?.toUpperCase() || null;
      const shippingLineId = cleanText(body.shipping_line_id, 128);
      if (!name) return writeJson({ ok: false, error: 'VESSEL_NAME_REQUIRED' }, 422);
      if (imo && !/^\\d{7}$/.test(imo)) return writeJson({ ok: false, error: 'INVALID_IMO' }, 422);
      if (shippingLineId) {
        const line = await db.prepare('SELECT id FROM shipping_lines WHERE id=? AND organization_id=? LIMIT 1')
          .bind(shippingLineId, profile.organization_id).all<{ id: string }>();
        if (!line.results.length) return writeJson({ ok: false, error: 'SHIPPING_LINE_NOT_FOUND' }, 404);
      }
      const id = crypto.randomUUID();
      await runStatement(db.prepare(
        'INSERT INTO vessels (id,organization_id,name,imo_number,flag_code,shipping_line_id,created_at) VALUES (?,?,?,?,?,?,?)',
      ).bind(id, profile.organization_id, name, imo, flagCode, shippingLineId, now));
      return writeJson({ ok: true, vessel: { id, name, imo_number: imo, flag_code: flagCode, shipping_line_id: shippingLineId } }, 201);
    }
    if (vesselMatch && request.method === 'PATCH') {
      const id = decodeURIComponent(vesselMatch[1]);
      const name = cleanText(body.name);
      const imo = cleanText(body.imo_number, 7);
      const flagCode = cleanText(body.flag_code, 2)?.toUpperCase() || null;
      const shippingLineId = cleanText(body.shipping_line_id, 128);
      if (!name) return writeJson({ ok: false, error: 'VESSEL_NAME_REQUIRED' }, 422);
      if (imo && !/^\\d{7}$/.test(imo)) return writeJson({ ok: false, error: 'INVALID_IMO' }, 422);
      if (shippingLineId) {
        const line = await db.prepare('SELECT id FROM shipping_lines WHERE id=? AND organization_id=? LIMIT 1')
          .bind(shippingLineId, profile.organization_id).all<{ id: string }>();
        if (!line.results.length) return writeJson({ ok: false, error: 'SHIPPING_LINE_NOT_FOUND' }, 404);
      }
      const result = await runStatement(db.prepare(
        'UPDATE vessels SET name=?,imo_number=?,flag_code=?,shipping_line_id=? WHERE id=? AND organization_id=?',
      ).bind(name, imo, flagCode, shippingLineId, id, profile.organization_id));
      if (!result.meta?.changes) return writeJson({ ok: false, error: 'VESSEL_NOT_FOUND' }, 404);
      return writeJson({ ok: true, vessel: { id, name, imo_number: imo, flag_code: flagCode, shipping_line_id: shippingLineId } });
    }
    if (vesselMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(vesselMatch[1]);
      const used = await db.prepare(
        'SELECT id FROM shipments WHERE vessel_id=? AND organization_id=? LIMIT 1',
      ).bind(id, profile.organization_id).all<{ id: string }>();
      if (used.results.length) return writeJson({ ok: false, error: 'VESSEL_IN_USE' }, 409);
      const result = await runStatement(db.prepare(
        'DELETE FROM vessels WHERE id=? AND organization_id=?',
      ).bind(id, profile.organization_id));
      if (!result.meta?.changes) return writeJson({ ok: false, error: 'VESSEL_NOT_FOUND' }, 404);
      return writeJson({ ok: true, deleted: true, id });
    }
    if (lineMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(lineMatch[1]);
      const statements = [
        db.prepare('UPDATE vessels SET shipping_line_id=NULL WHERE shipping_line_id=? AND organization_id=?')
          .bind(id, profile.organization_id),
        db.prepare('DELETE FROM shipping_lines WHERE id=? AND organization_id=?')
          .bind(id, profile.organization_id),
      ];
      await runBatch(db, statements);
      return writeJson({ ok: true, deleted: true, id });
    }
    if (contactMatch && request.method === 'DELETE') {
      const id = decodeURIComponent(contactMatch[1]);
      const result = await runStatement(db.prepare(
        'DELETE FROM shipping_line_contacts WHERE id=? AND organization_id=?',
      ).bind(id, profile.organization_id));
      if (!result.meta?.changes) return writeJson({ ok: false, error: 'SHIPPING_CONTACT_NOT_FOUND' }, 404);
      return writeJson({ ok: true, deleted: true, id });
    }
    if (path === '/api/maritime/contacts' && request.method === 'POST') {
      const shippingLineId = cleanText(body.shipping_line_id, 128);
      const fullName = cleanText(body.full_name);
      const phone = cleanText(body.phone, 80);
      if (!shippingLineId || !fullName || !phone) return writeJson({ ok: false, error: 'CONTACT_REQUIRED_FIELDS_MISSING' }, 422);
      const line = await db.prepare(
        'SELECT id FROM shipping_lines WHERE id=? AND organization_id=? LIMIT 1',
      ).bind(shippingLineId, profile.organization_id).all<{ id: string }>();
      if (!line.results.length) return writeJson({ ok: false, error: 'SHIPPING_LINE_NOT_FOUND' }, 404);
      const id = crypto.randomUUID();
      const roleTitle = cleanText(body.role_title, 120);
      const whatsapp = cleanText(body.whatsapp, 80);
      const email = cleanText(body.email, 200);
      const notes = cleanText(body.notes, 2000);
      const isPrimary = body.is_primary === true || body.is_primary === 1 ? 1 : 0;
      await runStatement(db.prepare(
        'INSERT INTO shipping_line_contacts (id,organization_id,shipping_line_id,full_name,role_title,phone,whatsapp,email,notes,is_primary,created_at,updated_at) ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      ).bind(id, profile.organization_id, shippingLineId, fullName, roleTitle, phone, whatsapp, email, notes, isPrimary, now, now));
      return writeJson({ ok: true, contact: { id, shipping_line_id: shippingLineId, full_name: fullName, role_title: roleTitle, phone, whatsapp, email, notes, is_primary: Boolean(isPrimary) } }, 201);
    }
    if (contactMatch && request.method === 'PATCH') {
      const id = decodeURIComponent(contactMatch[1]);
      const fullName = cleanText(body.full_name);
      const phone = cleanText(body.phone, 80);
      if (!fullName || !phone) return writeJson({ ok: false, error: 'CONTACT_REQUIRED_FIELDS_MISSING' }, 422);
      const roleTitle = cleanText(body.role_title, 120);
      const whatsapp = cleanText(body.whatsapp, 80);
      const email = cleanText(body.email, 200);
      const notes = cleanText(body.notes, 2000);
      const isPrimary = body.is_primary === true || body.is_primary === 1 ? 1 : 0;
      const result = await runStatement(db.prepare(
        'UPDATE shipping_line_contacts SET full_name=?,role_title=?,phone=?,whatsapp=?,email=?,notes=?,is_primary=?,updated_at=? ' +
        'WHERE id=? AND organization_id=?',
      ).bind(fullName, roleTitle, phone, whatsapp, email, notes, isPrimary, now, id, profile.organization_id));
      if (!result.meta?.changes) return writeJson({ ok: false, error: 'SHIPPING_CONTACT_NOT_FOUND' }, 404);
      return writeJson({ ok: true, contact: { id, full_name: fullName, role_title: roleTitle, phone, whatsapp, email, notes, is_primary: Boolean(isPrimary) } });
    }
    if (path === '/api/maritime/tracking-events' && request.method === 'POST') {
      const shipmentId = cleanText(body.shipment_id, 128);
      const eventCode = cleanText(body.status, 40);
      const eventTime = cleanText(body.event_time, 40) || now;
      const timeType = cleanText(body.time_type, 20) || 'actual';
      if (!shipmentId || !eventCode || !MARITIME_STATUSES.has(eventCode) || !Number.isFinite(Date.parse(eventTime)) || !['actual', 'estimated'].includes(timeType)) {
        return writeJson({ ok: false, error: 'INVALID_TRACKING_EVENT' }, 422);
      }
      const shipment = await db.prepare(
        'SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1',
      ).bind(shipmentId, profile.organization_id).all<{ id: string }>();
      if (!shipment.results.length) return writeJson({ ok: false, error: 'SHIPMENT_NOT_FOUND' }, 404);
      const id = crypto.randomUUID();
      const location = cleanText(body.location, 160);
      const notes = cleanText(body.notes, 2000);
      const source = cleanText(body.source, 100) || 'Customs OS';
      const statements = [
        db.prepare(
          'INSERT INTO shipment_tracking_events (id,organization_id,shipment_id,event_code,time_type,event_time,location,notes,source,created_by,created_at) ' +
          'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        ).bind(id, profile.organization_id, shipmentId, eventCode, timeType, new Date(eventTime).toISOString(), location, notes, source, profile.id || '', now),
        db.prepare(
          'UPDATE shipments SET current_status=?,current_location=?,updated_at=? WHERE id=? AND organization_id=?',
        ).bind(eventCode, location, now, shipmentId, profile.organization_id),
      ];
      await runBatch(db, statements);
      return writeJson({ ok: true, event: { id, shipment_id: shipmentId, event_code: eventCode, time_type: timeType, event_time: new Date(eventTime).toISOString(), location, notes, source } }, 201);
    }
    return writeJson({ ok: false, error: 'NOT_FOUND' }, 404);
  } catch {
    return writeJson({ ok: false, error: 'MARITIME_WRITE_UNAVAILABLE' }, 503);
  }
};

export const handleMaritimeReadApi = async (
  request: Request,
  db: MaritimeReadDatabase,
  url: URL,
  profile: MaritimeReadProfile,
): Promise<Response> => {
  if (!profile.organization_id) return json({ ok: false, error: 'ORGANIZATION_REQUIRED' }, 403);
  if (request.method !== 'GET') {
    const writablePath = url.pathname === '/api/maritime/tracking-events' ||
      url.pathname === '/api/maritime/vessels' || url.pathname.startsWith('/api/maritime/vessels/') ||
      url.pathname === '/api/maritime/shipping-lines' ||
      url.pathname.startsWith('/api/maritime/shipping-lines/') ||
      url.pathname === '/api/maritime/contacts' ||
      url.pathname.startsWith('/api/maritime/contacts/');
    if (writablePath && ['POST', 'PATCH', 'DELETE'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
        return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
      }
      return writeMaritime(request, db, url, profile);
    }
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ ok: false, error: 'ORIGIN_FORBIDDEN' }, 403);
  }

  if (url.pathname === '/api/maritime/bootstrap') {
    try {
      const [clients, shipments, vessels, lines, contacts, trackingEvents] = await Promise.all([
        db.prepare('SELECT id,name,national_id FROM clients WHERE organization_id=? ORDER BY name LIMIT 500')
          .bind(profile.organization_id).all(),
        db.prepare(SHIPMENTS_SQL).bind(profile.organization_id).all(),
        db.prepare(VESSELS_SQL).bind(profile.organization_id).all(),
        db.prepare(SHIPPING_LINES_SQL).bind(profile.organization_id).all(),
        db.prepare(CONTACTS_SQL).bind(profile.organization_id).all(),
        db.prepare(TRACKING_EVENTS_SQL).bind(profile.organization_id).all(),
      ]);
      return json({
        ok: true,
        clients: clients.results,
        shipments: shipments.results,
        vessels: vessels.results.map((row) => normalizeVessel(row as Record<string, unknown>)),
        shippingLines: lines.results,
        contacts: contacts.results,
        trackingEvents: trackingEvents.results,
      });
    } catch {
      return json({ ok: false, error: 'MARITIME_BOOTSTRAP_UNAVAILABLE' }, 503);
    }
  }

  if (url.pathname === '/api/maritime/vessels') {
    try {
      const rows = await db.prepare(VESSELS_SQL)
        .bind(profile.organization_id)
        .all();
      return json({
        ok: true,
        count: rows.results.length,
        vessels: rows.results.map((row) => normalizeVessel(row as Record<string, unknown>)),
      });
    } catch {
      return json({ ok: false, error: 'MARITIME_VESSELS_UNAVAILABLE' }, 503);
    }
  }

  if (url.pathname === '/api/maritime/shipments') {
    try {
      const rows = await db.prepare(SHIPMENTS_FOR_MARITIME_SQL)
        .bind(profile.organization_id)
        .all();
      return json({
        ok: true,
        count: rows.results.length,
        shipments: rows.results,
      });
    } catch {
      return json({ ok: false, error: 'MARITIME_SHIPMENTS_UNAVAILABLE' }, 503);
    }
  }

  if (url.pathname === '/api/maritime/tracking-events') {
    try {
      const rows = await db.prepare(TRACKING_EVENTS_SQL)
        .bind(profile.organization_id)
        .all();
      return json({ ok: true, count: rows.results.length, events: rows.results });
    } catch {
      return json({ ok: false, error: 'MARITIME_TRACKING_EVENTS_UNAVAILABLE' }, 503);
    }
  }

  return json({ ok: false, error: 'NOT_FOUND' }, 404);
};
