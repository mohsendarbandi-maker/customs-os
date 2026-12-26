import { describe, expect, it } from 'vitest';
import {
  handleDeclarationRegistrationApi,
  type DeclarationRegistrationD1Database,
  type DeclarationRegistrationD1Statement,
  type DeclarationRegistrationProfile,
} from './declaration-registration-api';

type Row = Record<string, unknown>;
const owner: DeclarationRegistrationProfile = {
  id: 'user-1', organization_id: 'org-1', role: 'owner', is_active: true,
};
const request = (method: string, pathname: string, body?: unknown) => new Request(
  'https://staging.example' + pathname,
  {
    method,
    headers: body === undefined ? {} : {
      'content-type': 'application/json',
      origin: 'https://staging.example',
      'sec-fetch-site': 'same-origin',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  },
);
const shipment: Row = {
  id: 'shipment-1', organization_id: 'org-1', case_id: null, client_id: 'client-1',
  bill_of_lading_no: 'BL-1', cargo_count: 81, cargo_count_unit: 'رول',
  display_name: 'فولاد ماهان تبریز', vessel_id: 'vessel-1', customs_office_id: 'office-1',
};
const customs: Row = { customs_office_id: 'office-1', customs_regime: 'import_definitive' };
const office: Row = { code: '123', name: 'گمرک آزمایشی', city: 'تهران' };

class FakeStatement implements DeclarationRegistrationD1Statement {
  private values: unknown[] = [];
  constructor(private readonly db: FakeD1, private readonly sql: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = Row>() { return this.db.first<T>(this.sql, this.values); }
  async all<T = Row>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return this.db.run(this.sql, this.values); }
}

class FakeD1 implements DeclarationRegistrationD1Database {
  declaration: Row | null = null;
  workflow: Row | null = null;
  fileRow: Row | null = null;
  queries: string[] = [];
  prepare(sql: string) { return new FakeStatement(this, sql); }
  async batch(statements: DeclarationRegistrationD1Statement[]) {
    const results = [];
    for (const statement of statements as FakeStatement[]) results.push(await statement.run());
    return results;
  }
  first<T>(sql: string, values: unknown[]): T | null {
    this.queries.push(sql);
    if (sql.includes('FROM shipments WHERE id=? AND organization_id=?')) {
      return values[0] === shipment.id && values[1] === owner.organization_id ? shipment as T : null;
    }
    if (sql.includes('FROM shipment_customs_data WHERE shipment_id=? AND organization_id=?')) {
      return values[0] === shipment.id && values[1] === owner.organization_id ? customs as T : null;
    }
    if (sql.includes('FROM customs_offices WHERE id=?')) return office as T;
    if (sql.includes('FROM file_manager_files WHERE id=? AND organization_id=?')) {
      return this.fileRow && this.fileRow.id === values[0] && this.fileRow.organization_id === values[1] ? this.fileRow as T : null;
    }
    if (sql.includes('FROM customs_declarations d LEFT JOIN shipment_customs_data')) {
      if (!this.declaration || this.declaration.id !== values[0] || this.declaration.organization_id !== values[1]) return null;
      return {
        id: this.declaration.id, organization_id: this.declaration.organization_id,
        shipment_id: this.declaration.shipment_id, customs_path: this.declaration.customs_path,
        customs_regime: this.declaration.customs_regime, vessel_type: null,
        cargo_description: 'فولاد', tariff_code: '7208', sata_code: null,
      } as T;
    }
    if (sql.includes('FROM customs_declaration_workflow WHERE declaration_id=?')) {
      return this.workflow && this.workflow.declaration_id === values[0] &&
        this.workflow.organization_id === values[1] ? this.workflow as T : null;
    }
    if (sql.includes('FROM customs_declarations WHERE shipment_id=? AND organization_id=?')) {
      return this.declaration && this.declaration.shipment_id === values[0] &&
        this.declaration.organization_id === values[1] ? this.declaration as T : null;
    }
    if (sql.includes('FROM customs_declarations WHERE organization_id=?')) {
      return this.declaration && this.declaration.organization_id === values[0] &&
        String(this.declaration.kottaj_number).trim().toLowerCase() === String(values[1]).trim().toLowerCase()
        ? { id: this.declaration.id, shipment_id: this.declaration.shipment_id } as T : null;
    }
    return null;
  }
  all<T>(_sql: string, _values: unknown[]): { results: T[] } { return { results: [] }; }
  run(sql: string, values: unknown[]): { meta?: { changes?: number } } {
    this.queries.push(sql);
    if (sql.startsWith('UPDATE customs_declarations SET declaration_file_manager_file_id=')) {
      const [fileId, fileName, filePath, uploadedAt, updatedAt, declarationId, shipmentId, organizationId] = values;
      if (!this.declaration || this.declaration.id !== declarationId ||
          this.declaration.shipment_id !== shipmentId || this.declaration.organization_id !== organizationId) {
        return { meta: { changes: 0 } };
      }
      Object.assign(this.declaration, {
        declaration_file_manager_file_id: fileId, declaration_file_name: fileName,
        declaration_file_path: filePath, declaration_file_uploaded_at: uploadedAt, updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith('INSERT INTO customs_declarations')) {
      const [id, organizationId, shipmentId, officeId, regime, kottaj, date, path, payment, amount, workflowStage, createdAt, updatedAt] = values;
      this.declaration = {
        id, organization_id: organizationId, case_id: null, shipment_id: shipmentId,
        customs_office_id: officeId, customs_regime: regime, kottaj_number: kottaj,
        declaration_date: date, customs_path: path, payment_reference: payment,
        total_duties_irr: amount, workflow_stage: workflowStage, declaration_file_name: null, created_at: createdAt, updated_at: updatedAt,
      };
      return { meta: { changes: 1 } };
    }
    if (sql.startsWith('UPDATE customs_declarations SET')) {
      if (!this.declaration || this.declaration.id !== values[8]) return { meta: { changes: 0 } };
      const [officeId, regime, kottaj, date, path, payment, amount, updatedAt] = values;
      Object.assign(this.declaration, {
        customs_office_id: officeId, customs_regime: regime, kottaj_number: kottaj,
        declaration_date: date, customs_path: path, payment_reference: payment,
        total_duties_irr: amount, updated_at: updatedAt,
      });
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT OR IGNORE INTO customs_declaration_workflow')) {
      if (this.workflow) return { meta: { changes: 0 } };
      const [id, organizationId, declarationId, currentStage, evaluationState, expertiseState, cashierState,
        loadingPermitState, exitState, portChargesState, procedureState, createdBy, updatedBy, createdAt, updatedAt] = values;
      this.workflow = {
        id, organization_id: organizationId, declaration_id: declarationId, current_stage: currentStage,
        evaluation_state: evaluationState, expertise_state: expertiseState, cashier_state: cashierState,
        loading_permit_state: loadingPermitState, exit_state: exitState, port_charges_state: portChargesState,
        procedure_state: procedureState, notes: null, created_by: createdBy, updated_by: updatedBy,
        created_at: createdAt, updated_at: updatedAt, last_event_type: 'saved',
      };
      return { meta: { changes: 1 } };
    }
    return { meta: { changes: 0 } };
  }
}

const parse = async (response: Response) => response.json() as Promise<Row>;

describe('Cloudflare D1 declaration registration API', () => {
  it('reads the shipment, previous declaration and customs office from the active organization', async () => {
    const db = new FakeD1();
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1');
    const response = await handleDeclarationRegistrationApi(request('GET', url.pathname), db, url, owner);
    const body = await parse(response);

    expect(response.status).toBe(200);
    expect(body.shipment).toMatchObject({ id: 'shipment-1', display_name: 'فولاد ماهان تبریز' });
    expect(body.customsRegime).toBe('import_definitive');
    expect(body.officeSummary).toContain('گمرک آزمایشی');
    expect(body.declaration).toBeNull();
    expect(db.queries.some(sql => sql.includes('WHERE id=? AND organization_id=?'))).toBe(true);
  });

  it('creates a declaration in D1 and persists the evaluator in the workflow state', async () => {
    const db = new FakeD1();
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1');
    const response = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      kottajNumber: '38788551',
      declarationDate: '2026-12-24T05:30:00.000Z',
      customsPath: 'red',
      evaluatorNumber: '3',
      paymentReference: '204001174110500008100017246464',
      totalDutiesIrr: '83083117099',
    }), db, url, owner);
    const body = await parse(response);

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.declaration).toMatchObject({
      kottaj_number: '38788551', customs_path: 'red',
      payment_reference: '204001174110500008100017246464',
      total_duties_irr: 83083117099,
    });
    expect(body.evaluatorSaved).toBe(true);
    expect(JSON.parse(String(db.workflow?.evaluation_state))).toMatchObject({
      status: 'required', evaluator_number: '3',
    });
  });

  it('rejects duplicate kottaj numbers and does not change the stored declaration', async () => {
    const db = new FakeD1();
    db.declaration = {
      id: 'decl-existing', organization_id: 'org-1', shipment_id: 'another-shipment',
      kottaj_number: '38788551', customs_path: 'yellow',
    };
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1');
    const response = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      kottajNumber: '38788551', declarationDate: '2026-12-24T05:30:00.000Z',
      customsPath: 'red',
    }), db, url, owner);
    const body = await parse(response);

    expect(response.status).toBe(409);
    expect(body.error).toBe('KOTTAJ_ALREADY_EXISTS');
    expect(db.declaration?.shipment_id).toBe('another-shipment');
  });

  it('attaches a same-shipment Telegram file to the declaration without copying its binary', async () => {
    const db = new FakeD1();
    db.declaration = {
      id: 'decl-1', organization_id: owner.organization_id, shipment_id: shipment.id,
      kottaj_number: '38788551', declaration_file_name: null,
    };
    db.fileRow = {
      id: 'file-1', organization_id: owner.organization_id, shipment_id: shipment.id,
      client_id: 'client-1', file_asset_id: 'asset-1', original_name: 'اظهارنامه.pdf',
      mime_type: 'application/pdf', is_archived: 0,
    };
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1/file');
    const response = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      fileManagerFileId: 'file-1',
    }), db, url, owner);
    const body = await parse(response);
    expect(response.status).toBe(200);
    expect(body.declaration).toMatchObject({
      declaration_file_manager_file_id: 'file-1',
      declaration_file_name: 'اظهارنامه.pdf',
    });
    expect(db.declaration?.declaration_file_path).toBe('telegram://asset-1');
  });

  it('rejects a declaration file from a different shipment or an archived file', async () => {
    const db = new FakeD1();
    db.declaration = {
      id: 'decl-1', organization_id: owner.organization_id, shipment_id: shipment.id,
      kottaj_number: '38788551',
    };
    db.fileRow = {
      id: 'file-sibling', organization_id: owner.organization_id, shipment_id: 'shipment-sibling',
      client_id: 'client-1', file_asset_id: 'asset-sibling', original_name: 'اظهارنامه.pdf',
      mime_type: 'application/pdf', is_archived: 0,
    };
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1/file');
    const sibling = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      fileManagerFileId: 'file-sibling',
    }), db, url, owner);
    expect(sibling.status).toBe(409);
    expect(db.declaration?.declaration_file_manager_file_id).toBeUndefined();

    db.fileRow = { ...db.fileRow, id: 'file-archived', shipment_id: shipment.id, is_archived: 1 };
    const archived = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      fileManagerFileId: 'file-archived',
    }), db, url, owner);
    expect(archived.status).toBe(404);
  });

  it('requires the customs office and procedure selected in Stage 2', async () => {
    const db = new FakeD1();
    const noOffice = { customs_office_id: null, customs_regime: 'import_definitive' };
    const original = customs.customs_office_id;
    (customs as Row).customs_office_id = noOffice.customs_office_id;
    const url = new URL('https://staging.example/api/declaration-registration/shipment-1');
    const response = await handleDeclarationRegistrationApi(request('POST', url.pathname, {
      kottajNumber: '38788551', declarationDate: '2026-12-24T05:30:00.000Z', customsPath: 'red',
    }), db, url, owner);
    const body = await parse(response);
    (customs as Row).customs_office_id = original;

    expect(response.status).toBe(409);
    expect(body.error).toBe('CUSTOMS_OFFICE_REQUIRED');
  });
});
