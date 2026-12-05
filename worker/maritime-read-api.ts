export interface MaritimeReadStatement {
  bind(...values: unknown[]): MaritimeReadStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface MaritimeReadDatabase {
  prepare(sql: string): MaritimeReadStatement;
}

export interface MaritimeReadProfile {
  organization_id: string;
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

export const handleMaritimeReadApi = async (
  request: Request,
  db: MaritimeReadDatabase,
  url: URL,
  profile: MaritimeReadProfile,
): Promise<Response> => {
  if (request.method !== 'GET') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }
  if (!profile.organization_id) {
    return json({ ok: false, error: 'ORGANIZATION_REQUIRED' }, 403);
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
