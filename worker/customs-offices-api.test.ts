import { describe, expect, it } from 'vitest';
import {
  handleCustomsOfficesApi,
  type CustomsOffice,
  type CustomsOfficesDatabase,
  type CustomsOfficesStatement,
} from './customs-offices-api';

class Statement implements CustomsOfficesStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Record<string, unknown>>() { return this.db.first<T>(this.sql, this.values); }
  async all<T = Record<string, unknown>>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return { meta: { changes: this.db.run(this.sql, this.values) } }; }
}

class FakeD1 implements CustomsOfficesDatabase {
  offices: CustomsOffice[] = [];
  references = { shipments: 0, shipment_customs_data: 0, customs_declarations: 0, cases: 0, file_manager_folders: 0 };
  prepare(sql: string) { return new Statement(sql, this); }
  async batch(statements: CustomsOfficesStatement[]) {
    for (const statement of statements as Statement[]) this.run(statement.sql, statement.values);
    return [];
  }
  first<T>(sql: string, values: unknown[]): T | null {
    if (sql.includes('SELECT id FROM customs_offices WHERE code = ? AND id <> ?')) {
      const row = this.offices.find((item) => item.code === values[0] && item.id !== values[1]);
      return row ? { id: row.id } as T : null;
    }
    if (sql.includes('SELECT id FROM customs_offices WHERE code = ?')) {
      const row = this.offices.find((item) => item.code === values[0]);
      return row ? { id: row.id } as T : null;
    }
    if (sql.includes('FROM customs_offices WHERE id = ?')) {
      return (this.offices.find((item) => item.id === values[0] &&
        (item.organization_id === null || item.organization_id === values[1])) || null) as T | null;
    }
    if (sql.includes('AS file_manager_folders')) return { ...this.references } as T;
    throw new Error('Unexpected query: ' + sql);
  }
  all<T>(sql: string, values: unknown[]) {
    if (!sql.includes('FROM customs_offices')) throw new Error('Unexpected query: ' + sql);
    return { results: this.offices.filter((item) => item.organization_id === null || item.organization_id === values[0]) as T[] };
  }
  run(sql: string, values: unknown[]) {
    if (sql.startsWith('INSERT INTO customs_offices')) {
      this.offices.push({
        id: String(values[0]), organization_id: null, code: String(values[1]), name: String(values[2]),
        city: String(values[3]), is_active: Boolean(values[4]), created_at: String(values[5]),
      });
      return 1;
    }
    if (sql.startsWith('UPDATE customs_offices')) {
      const row = this.offices.find((item) => item.id === values[5]);
      if (!row) return 0;
      row.code = String(values[0]); row.name = String(values[1]); row.city = String(values[2]); row.is_active = Boolean(values[3]);
      return 1;
    }
    if (sql.startsWith('DELETE FROM customs_offices')) {
      const index = this.offices.findIndex((item) => item.id === values[0]);
      if (index < 0) return 0;
      this.offices.splice(index, 1);
      return 1;
    }
    if (sql.startsWith('INSERT INTO customs_os_audit_events')) return 1;
    throw new Error('Unexpected write: ' + sql);
  }
}

const profile = { id: 'owner-1', organization_id: 'org-1', role: 'owner', is_active: true };
const makeRequest = (method: string, path: string, body?: unknown, origin = 'https://customs.example') =>
  new Request('https://customs.example' + path, {
    method,
    headers: { ...(method === 'GET' ? {} : { origin }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe('Cloudflare D1 customs offices API', () => {
  it('lists shared and same-organization offices without exposing another organization', async () => {
    const db = new FakeD1();
    db.offices = [
      { id: 'shared', organization_id: null, code: '20100', name: 'انزلی', city: 'انزلی', is_active: true, created_at: '2026-01-01' },
      { id: 'private', organization_id: 'org-2', code: '2', name: 'خصوصی', city: 'شهر', is_active: true, created_at: '2026-01-01' },
      { id: 'local', organization_id: 'org-1', code: '3', name: 'محلی', city: 'شهر', is_active: true, created_at: '2026-01-01' },
    ];
    const url = new URL('https://customs.example/api/customs-offices');
    const response = await handleCustomsOfficesApi(makeRequest('GET', url.pathname), db, url, profile);
    const body = await response.json() as { items: CustomsOffice[] };
    expect(response.status).toBe(200);
    expect(body.items.map((item) => item.id)).toEqual(['shared', 'local']);
  });

  it('creates and updates shared reference records for the owner', async () => {
    const db = new FakeD1();
    const url = new URL('https://customs.example/api/customs-offices');
    const created = await handleCustomsOfficesApi(
      makeRequest('POST', url.pathname, { code: '۲۰۱۰۰', name: 'گمرک انزلی', city: 'انزلی', is_active: true }),
      db, url, profile,
    );
    expect(created.status).toBe(201);
    expect(db.offices[0].code).toBe('20100');

    const editUrl = new URL(url.toString() + '/' + db.offices[0].id);
    const updated = await handleCustomsOfficesApi(
      makeRequest('PATCH', editUrl.pathname, { code: '20101', name: 'گمرک جدید', city: 'انزلی', is_active: false }),
      db, editUrl, profile,
    );
    expect(updated.status).toBe(200);
    expect(db.offices[0]).toMatchObject({ code: '20101', name: 'گمرک جدید', is_active: false });
  });

  it('rejects cross-origin writes and non-owner mutations', async () => {
    const db = new FakeD1();
    const url = new URL('https://customs.example/api/customs-offices');
    const crossOrigin = await handleCustomsOfficesApi(
      makeRequest('POST', url.pathname, { code: '1', name: 'A', city: 'B' }, 'https://attacker.example'),
      db, url, profile,
    );
    const broker = await handleCustomsOfficesApi(
      makeRequest('POST', url.pathname, { code: '1', name: 'A', city: 'B' }),
      db, url, { ...profile, role: 'broker' },
    );
    expect(crossOrigin.status).toBe(403);
    expect(broker.status).toBe(403);
    expect(db.offices).toHaveLength(0);
  });

  it('deletes an unused office only after the reference guard succeeds', async () => {
    const db = new FakeD1();
    db.offices.push({ id: 'unused', organization_id: null, code: '99999', name: 'گمرک آزمایشی', city: 'شهر', is_active: true, created_at: '2026-01-01' });
    const url = new URL('https://customs.example/api/customs-offices/unused');
    const response = await handleCustomsOfficesApi(makeRequest('DELETE', url.pathname), db, url, profile);
    expect(response.status).toBe(204);
    expect(db.offices).toHaveLength(0);
  });

  it('blocks deletion of offices referenced by operational records or file folders', async () => {
    const db = new FakeD1();
    db.offices.push({ id: 'used', organization_id: null, code: '20100', name: 'انزلی', city: 'انزلی', is_active: true, created_at: '2026-01-01' });
    db.references.file_manager_folders = 109;
    const url = new URL('https://customs.example/api/customs-offices/used');
    const response = await handleCustomsOfficesApi(makeRequest('DELETE', url.pathname), db, url, profile);
    const body = await response.json() as { error: string; references: Record<string, number> };
    expect(response.status).toBe(409);
    expect(body.error).toBe('CUSTOMS_OFFICE_IN_USE');
    expect(body.references.file_manager_folders).toBe(109);
    expect(db.offices).toHaveLength(1);
  });
});
