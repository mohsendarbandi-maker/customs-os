import { describe, expect, it } from 'vitest';
import {
  handleReportSyncApi,
  type ReportSyncDatabase,
  type ReportSyncStatement,
} from './report-sync-api';

type Row = Record<string, unknown>;

class FakeStatement implements ReportSyncStatement {
  private values: unknown[] = [];
  constructor(private readonly db: FakeD1, private readonly sql: string) {}
  bind(...values: unknown[]) {
    this.values = values;
    return this;
  }
  async all<T = Row>() {
    return this.db.all<T>(this.sql, this.values);
  }
}

class FakeD1 implements ReportSyncDatabase {
  failShipmentDocuments = false;
  queries: Array<{ sql: string; values: unknown[] }> = [];
  prepare(sql: string) {
    return new FakeStatement(this, sql);
  }
  all<T>(sql: string, values: unknown[]) {
    this.queries.push({ sql, values });
    if (sql.includes('FROM shipments s') && sql.includes('LEFT JOIN cases c')) {
      return { results: [{ id: 'shipment-1', display_name: '141 رول', current_status: 'in_transit' }] as T[] };
    }
    if (sql.includes('FROM cases c LEFT JOIN clients')) {
      return { results: [{ id: 'case-1', case_number: 'CASE-1' }] as T[] };
    }
    if (sql.includes('FROM customs_declarations d')) {
      return { results: [{ id: 'decl-1', kottaj_number: 'K-1', shipment_name: '141 رول' }] as T[] };
    }
    if (sql.includes('FROM customs_declaration_workflow WHERE')) {
      return { results: [{
        id: 'workflow-1',
        declaration_id: 'decl-1',
        evaluation_state: JSON.stringify({ status: 'required' }),
        expertise_state: '{}',
        cashier_state: '{}',
        loading_permit_state: '{}',
        exit_state: '{}',
        port_charges_state: '{}',
        procedure_state: '{}',
      }] as T[] };
    }
    if (sql.includes('FROM declaration_checklist_items')) {
      return { results: [{ id: 'check-1', declaration_id: 'decl-1', completed: 1, is_active: 1 }] as T[] };
    }
    if (sql.includes('FROM declaration_exit_checklist_items')) {
      return { results: [{ id: 'exit-1', declaration_id: 'decl-1', completed: 0 }] as T[] };
    }
    if (sql.includes('FROM permits')) {
      return { results: [{ id: 'permit-1', case_id: 'case-1', permit_type: 'standard', status: 'pending' }] as T[] };
    }
    if (sql.includes('FROM case_exit_operations')) {
      return { results: [{ id: 'case-exit-1', case_id: 'case-1', exit_status: 'pending' }] as T[] };
    }
    if (sql.includes('FROM customs_declaration_workflow_events')) {
      return { results: [{ id: 'event-1', declaration_id: 'decl-1', event_type: 'stage_changed' }] as T[] };
    }
    if (sql.includes('FROM customs_os_audit_events')) {
      return { results: [{ id: 'audit-1', action: 'update', entity_type: 'declaration_checklist', entity_id: 'check-1' }] as T[] };
    }
    if (sql.includes('FROM file_manager_files f')) {
      return { results: [{ id: 'fm-file-1', original_name: 'بارنامه اصلی.pdf', document_type: 'bill_of_lading', folder_name: 'اسناد حمل' }] as T[] };
    }
    if (sql.includes('FROM customs_documents')) {
      return { results: [{ id: 'doc-1', original_name: 'بارنامه.pdf', is_archived: 0 }] as T[] };
    }
    if (sql.includes('FROM shipment_documents sd')) {
      if (this.failShipmentDocuments) throw new Error('optional table unavailable');
      return { results: [{ id: 'ship-doc-1', shipment_id: 'shipment-1', telegram_archive_requested: 1 }] as T[] };
    }
    if (sql.includes('FROM registration_orders')) {
      return { results: [{ id: 'order-1', order_number: '31821970', is_closed: 0 }] as T[] };
    }
    throw new Error('Unexpected query: ' + sql);
  }
}

const owner = {
  id: 'owner-1',
  organization_id: 'org-1',
  role: 'owner',
  is_active: true,
};

const reportRequest = (method = 'GET', origin = 'https://reports.darbandicommercial.ir') =>
  new Request('https://mobile.darbandicommercial.ir/api/report-sync/snapshot', {
    method,
    headers: {
      origin,
      'sec-fetch-site': 'same-site',
    },
  });

describe('read-only report app operational sync API', () => {
  it('returns organization-scoped live shipment, declaration, checklist and document metadata', async () => {
    const db = new FakeD1();
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest(), db, url, owner);
    const body = await response.json() as Row;

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://reports.darbandicommercial.ir');
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(body).toMatchObject({
      ok: true,
      source: 'customs-os-d1',
      mode: 'connected_read_only',
    });
    expect((body.shipments as Row[])[0]).toMatchObject({ id: 'shipment-1', display_name: '141 رول' });
    expect((body.declarations as Row[])[0]).toMatchObject({ id: 'decl-1', kottaj_number: 'K-1' });
    expect((body.workflows as Row[])[0].evaluation_state).toEqual({ status: 'required' });
    expect((body.declaration_checklists as Row[])[0].completed).toBe(true);
    expect((body.exit_checklists as Row[])[0].completed).toBe(false);
    expect((body.audit_events as Row[])[0]).toMatchObject({ id: 'audit-1', action: 'update' });
    expect(((body.documents as Row).file_manager as Row[])[0]).toMatchObject({ id: 'fm-file-1', original_name: 'بارنامه اصلی.pdf' });
    expect((body.documents as Row).customs).toEqual([
      { id: 'doc-1', original_name: 'بارنامه.pdf', is_archived: false },
    ]);
    expect((body.permits as Row[])[0]).toMatchObject({ id: 'permit-1', status: 'pending' });
    expect((body.case_exit_operations as Row[])[0]).toMatchObject({ id: 'case-exit-1', exit_status: 'pending' });
    expect((body.registration_orders as Row[])[0].is_closed).toBe(false);
    expect(body.warnings).toEqual([]);
    expect(db.queries).toHaveLength(14);
    expect(db.queries.every(query => query.values[0] === 'org-1')).toBe(true);
    expect(db.queries.every(query => !/\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(query.sql))).toBe(true);
  });

  it('rejects unapproved origins before accessing D1', async () => {
    const db = new FakeD1();
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest('GET', 'https://evil.example'), db, url, owner);
    expect(response.status).toBe(403);
    expect(db.queries).toHaveLength(0);
  });

  it('returns a CORS-readable 401 when the main-site session is missing', async () => {
    const db = new FakeD1();
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest(), db, url, null);
    expect(response.status).toBe(401);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://reports.darbandicommercial.ir');
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(await response.json()).toMatchObject({ ok: false, error: 'UNAUTHENTICATED' });
    expect(db.queries).toHaveLength(0);
  });

  it('rejects inactive and unsupported roles', async () => {
    const db = new FakeD1();
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest(), db, url, {
      ...owner,
      role: 'client',
    });
    expect(response.status).toBe(403);
    expect(db.queries).toHaveLength(0);
  });

  it('answers the report app CORS preflight before requiring a database binding', async () => {
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest('OPTIONS'), null, url);
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('https://reports.darbandicommercial.ir');
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('returns an explicit service-unavailable result when the D1 binding is missing', async () => {
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest(), null, url, owner);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: 'REPORT_SYNC_DATABASE_UNAVAILABLE' });
  });

  it('returns partial data with an explicit warning when an optional source is unavailable', async () => {
    const db = new FakeD1();
    db.failShipmentDocuments = true;
    const url = new URL('https://mobile.darbandicommercial.ir/api/report-sync/snapshot');
    const response = await handleReportSyncApi(reportRequest(), db, url, owner);
    const body = await response.json() as Row;
    expect(response.status).toBe(200);
    expect(body.warnings).toContain('shipment_documents');
    expect((body.documents as Row).shipment).toEqual([]);
  });
});
