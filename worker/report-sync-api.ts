export interface ReportSyncStatement {
  bind(...values: unknown[]): ReportSyncStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface ReportSyncDatabase {
  prepare(sql: string): ReportSyncStatement;
}

export interface ReportSyncProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id?: string | null;
}

const REPORTS_ORIGIN = 'https://reports.darbandicommercial.ir';
const READ_ROLES = new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse']);
const parseObject = (value: unknown): Record<string, unknown> => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
};

const json = (
  request: Request,
  url: URL,
  body: unknown,
  status = 200,
): Response => {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'vary': 'Origin',
  });
  const origin = request.headers.get('origin');
  if (origin === REPORTS_ORIGIN) {
    headers.set('access-control-allow-origin', REPORTS_ORIGIN);
    headers.set('access-control-allow-credentials', 'true');
    headers.set('access-control-allow-methods', 'GET, OPTIONS');
    headers.set('access-control-allow-headers', 'Content-Type');
    headers.set('access-control-max-age', '600');
  } else if (origin === url.origin) {
    headers.set('access-control-allow-origin', url.origin);
  }
  return new Response(JSON.stringify(body), { status, headers });
};

const fail = (
  request: Request,
  url: URL,
  error: string,
  status: number,
): Response => json(request, url, { ok: false, error }, status);

const hasAllowedOrigin = (request: Request, url: URL): boolean => {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin && origin !== REPORTS_ORIGIN) return false;
  return request.headers.get('sec-fetch-site') !== 'cross-site';
};

async function readRows<T>(
  db: ReportSyncDatabase,
  sql: string,
  organizationId: string,
  warnings: string[],
  name: string,
): Promise<T[]> {
  try {
    const result = await db.prepare(sql).bind(organizationId).all<T>();
    return result.results;
  } catch {
    warnings.push(name);
    return [];
  }
}

export const handleReportSyncApi = async (
  request: Request,
  db: ReportSyncDatabase | null,
  url: URL,
  profile?: ReportSyncProfile | null,
): Promise<Response> => {
  if (url.pathname !== '/api/report-sync/snapshot') {
    return fail(request, url, 'NOT_FOUND', 404);
  }
  if (!hasAllowedOrigin(request, url)) {
    return fail(request, url, 'ORIGIN_FORBIDDEN', 403);
  }
  if (request.method === 'OPTIONS') {
    if (request.headers.get('origin') !== REPORTS_ORIGIN) {
      return fail(request, url, 'ORIGIN_FORBIDDEN', 403);
    }
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': REPORTS_ORIGIN,
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET, OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        'access-control-max-age': '600',
        'vary': 'Origin',
      },
    });
  }
  if (request.method !== 'GET') {
    return fail(request, url, 'METHOD_NOT_ALLOWED', 405);
  }
  if (!db) return fail(request, url, 'REPORT_SYNC_DATABASE_UNAVAILABLE', 503);
  if (profile == null) return fail(request, url, 'UNAUTHENTICATED', 401);
  if (!profile.is_active || !profile.id || !profile.organization_id || !READ_ROLES.has(profile.role)) {
    return fail(request, url, 'FORBIDDEN', 403);
  }

  const warnings: string[] = [];
  const org = profile.organization_id;
  const [shipments, cases, declarations, workflowsRaw, checklistRaw, exitChecklistRaw,
    permits, caseExitOperations, workflowEvents, auditEvents, fileManagerFiles, customsDocuments, shipmentDocuments, registrationOrders] = await Promise.all([
    readRows<Record<string, unknown>>(
      db,
      'SELECT s.id,s.case_id,s.registration_order_id,' +
      'COALESCE(s.client_id,c.client_id) AS client_id,cl.name AS client_name,' +
      's.vessel_id,v.name AS vessel_name,s.shipping_line,s.bill_of_lading_no,' +
      's.bill_of_lading_year,s.voyage_no,s.origin_port,s.destination_port,' +
      's.cargo_count,s.cargo_count_unit,s.net_weight_kg,s.gross_weight_kg,' +
      's.current_status,s.current_location,s.display_name,s.tally_no,s.release_invoice_no,' +
      's.release_invoice_date,s.release_status,s.electronic_release_no,s.customs_office_id,' +
      's.ship_passed,s.ship_passed_at,s.ship_passed_by,s.transport_documents_status,' +
      's.release_invoice_payment_status,s.created_at,sc.registration_order_no,' +
      'sc.customs_regime,sc.sata_code,sc.cargo_description ' +
      'FROM shipments s ' +
      'LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id ' +
      'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id ' +
      'LEFT JOIN vessels v ON v.id=s.vessel_id AND v.organization_id=s.organization_id ' +
      'LEFT JOIN shipment_customs_data sc ON sc.shipment_id=s.id AND sc.organization_id=s.organization_id ' +
      'WHERE s.organization_id=? ORDER BY s.created_at DESC,s.id DESC LIMIT 500',
      org, warnings, 'shipments',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT c.id,c.case_number,c.status,c.client_id,cl.name AS client_name,' +
      'c.customs_office_id,c.registration_order_no,c.proforma_no,c.cargo_description,' +
      'c.cargo_count,c.cargo_count_unit,c.net_weight_kg,c.gross_weight_kg,' +
      'c.warehouse_receipt_no,c.warehouse_receipt_date,c.release_status,c.valuation_status,' +
      'c.unloading_date,c.vessel_type,c.customs_regime,c.origin_country_code,' +
      'c.transaction_country_code,c.delivery_term,c.invoice_amount,c.invoice_currency,' +
      'c.insurance_amount_irr,c.tariff_code,c.customs_fx_rate_irr,c.customs_value_irr,' +
      'c.import_duty_irr,c.vat_irr,c.total_payable_irr,c.display_name,c.created_at,c.updated_at,' +
      '(SELECT COUNT(*) FROM shipments s WHERE s.case_id=c.id AND s.organization_id=c.organization_id) AS shipment_count,' +
      '(SELECT s.id FROM shipments s WHERE s.case_id=c.id AND s.organization_id=c.organization_id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) AS latest_shipment_id,' +
      '(SELECT s.display_name FROM shipments s WHERE s.case_id=c.id AND s.organization_id=c.organization_id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) AS shipment_display_name,' +
      '(SELECT s.bill_of_lading_no FROM shipments s WHERE s.case_id=c.id AND s.organization_id=c.organization_id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) AS bill_of_lading_no,' +
      '(SELECT v.name FROM shipments s LEFT JOIN vessels v ON v.id=s.vessel_id AND v.organization_id=s.organization_id WHERE s.case_id=c.id AND s.organization_id=c.organization_id ORDER BY s.created_at DESC,s.id DESC LIMIT 1) AS vessel_name,' +
      '(SELECT d.kottaj_number FROM customs_declarations d WHERE d.case_id=c.id AND d.organization_id=c.organization_id ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS kottaj_number ' +
      'FROM cases c LEFT JOIN clients cl ON cl.id=c.client_id AND cl.organization_id=c.organization_id ' +
      'WHERE c.organization_id=? ORDER BY c.updated_at DESC,c.id DESC LIMIT 500',
      org, warnings, 'cases',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT d.id,d.case_id,d.shipment_id,d.kottaj_number,d.customs_regime,d.customs_path,' +
      'd.declaration_date,d.payment_reference,d.total_duties_irr,d.declaration_file_name,' +
      'd.declaration_file_manager_file_id,d.customs_office_id,d.workflow_stage,d.created_at,' +
      'sc.tariff_code,sc.cargo_description,sc.sata_code,s.display_name AS shipment_name,' +
      's.bill_of_lading_no,cl.name AS client_name,co.name AS customs_office_name ' +
      'FROM customs_declarations d ' +
      'LEFT JOIN shipments s ON s.id=d.shipment_id AND s.organization_id=d.organization_id ' +
      'LEFT JOIN cases c ON c.id=COALESCE(d.case_id,s.case_id) AND c.organization_id=d.organization_id ' +
      'LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=d.organization_id ' +
      'LEFT JOIN customs_offices co ON co.id=d.customs_office_id ' +
      'LEFT JOIN shipment_customs_data sc ON sc.shipment_id=d.shipment_id AND sc.organization_id=d.organization_id ' +
      'WHERE d.organization_id=? ORDER BY d.created_at DESC,d.id DESC LIMIT 500',
      org, warnings, 'declarations',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT * FROM customs_declaration_workflow WHERE organization_id=? ORDER BY updated_at DESC LIMIT 500',
      org, warnings, 'workflows',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,declaration_id,item_key,item_label,completed,completed_at,completed_by,' +
      'note,sort_order,source,is_active,updated_at FROM declaration_checklist_items ' +
      'WHERE organization_id=? ORDER BY updated_at DESC,id DESC LIMIT 2000',
      org, warnings, 'declaration_checklists',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,declaration_id,item_key,completed,completed_at,completed_by ' +
      'FROM declaration_exit_checklist_items WHERE organization_id=? ORDER BY declaration_id,item_key LIMIT 2000',
      org, warnings, 'exit_checklists',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,case_id,permit_type,permit_number,issuing_authority,status,issued_at,expires_at,created_at,updated_at ' +
      'FROM permits WHERE organization_id=? ORDER BY created_at DESC,id DESC LIMIT 1000',
      org, warnings, 'permits',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,organization_id,case_id,exit_status,exit_permit_no,exit_permit_date,' +
      'exit_authorized_at,exit_at,vehicle_plate,driver_name,driver_national_id,notes,' +
      'created_by,created_at,updated_at FROM case_exit_operations ' +
      'WHERE organization_id=? ORDER BY updated_at DESC,id DESC LIMIT 500',
      org, warnings, 'case_exit_operations',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,declaration_id,event_type,previous_stage,current_stage,changed_fields,actor_id,created_at ' +
      'FROM customs_declaration_workflow_events WHERE organization_id=? ' +
      'ORDER BY created_at DESC,id DESC LIMIT 1000',
      org, warnings, 'workflow_events',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,action,entity_type,entity_id,actor_user_id,request_id,created_at ' +
      'FROM customs_os_audit_events WHERE organization_id=? ' +
      'ORDER BY created_at DESC,id DESC LIMIT 2000',
      org, warnings, 'audit_events',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT f.id,f.folder_id,f.shipment_id,f.client_id,f.file_asset_id,f.original_name,' +
      'f.mime_type,f.size_bytes,f.document_type,f.tags,f.metadata,f.shipment_document_id,' +
      'f.customs_document_id,f.operation_sections,f.created_at,' +
      'd.display_name AS folder_name,d.relative_path AS folder_path ' +
      'FROM file_manager_files f LEFT JOIN file_manager_folders d ' +
      'ON d.id=f.folder_id AND d.organization_id=f.organization_id ' +
      'WHERE f.organization_id=? AND COALESCE(f.is_archived,0)=0 ' +
      'ORDER BY f.created_at DESC,f.id DESC LIMIT 2000',
      org, warnings, 'file_manager_files',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,client_id,case_id,shipment_id,document_type,original_name,display_name,' +
      'status,document_number,issue_date,issue_date_shamsi,is_archived,mime_type,size_bytes,' +
      'storage_backend,file_asset_id,folder_id,created_at FROM customs_documents ' +
      'WHERE organization_id=? AND COALESCE(is_archived,0)=0 ' +
      'ORDER BY created_at DESC,id DESC LIMIT 1000',
      org, warnings, 'customs_documents',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT sd.id,sd.shipment_id,sd.document_name,sd.original_file_name,sd.mime_type,' +
      'sd.file_size_bytes,sd.telegram_archive_requested,sd.created_at ' +
      'FROM shipment_documents sd JOIN shipments s ON s.id=sd.shipment_id ' +
      'AND s.organization_id=sd.organization_id ' +
      'WHERE s.organization_id=? AND COALESCE(sd.is_archived,0)=0 ' +
      'ORDER BY sd.created_at DESC,sd.id DESC LIMIT 1000',
      org, warnings, 'shipment_documents',
    ),
    readRows<Record<string, unknown>>(
      db,
      'SELECT id,client_id,order_number,case_id,is_closed,bank_name,bank_branch,' +
      'bank_branch_code,payment_instrument_code,currency,value_amount,net_weight_kg,created_at ' +
      'FROM registration_orders WHERE organization_id=? ORDER BY created_at DESC,id DESC LIMIT 500',
      org, warnings, 'registration_orders',
    ),
  ]);

  const workflows = workflowsRaw.map(row => ({
    ...row,
    evaluation_state: parseObject(row.evaluation_state),
    expertise_state: parseObject(row.expertise_state),
    cashier_state: parseObject(row.cashier_state),
    loading_permit_state: parseObject(row.loading_permit_state),
    exit_state: parseObject(row.exit_state),
    port_charges_state: parseObject(row.port_charges_state),
    procedure_state: parseObject(row.procedure_state),
  }));
  const declarationChecklists = checklistRaw.map(row => ({
    ...row,
    completed: Boolean(row.completed),
    is_active: Boolean(row.is_active),
  }));
  const declarationExitChecklists = exitChecklistRaw.map(row => ({
    ...row,
    completed: Boolean(row.completed),
  }));
  const documents = {
    customs: customsDocuments.map(row => ({
      ...row,
      is_archived: Boolean(row.is_archived),
    })),
    shipment: shipmentDocuments.map(row => ({
      ...row,
      telegram_archive_requested: Boolean(row.telegram_archive_requested),
    })),
  };

  return json(request, url, {
    ok: true,
    source: 'customs-os-d1',
    mode: 'connected_read_only',
    snapshot_at: new Date().toISOString(),
    counts: {
      shipments: shipments.length,
      cases: cases.length,
      declarations: declarations.length,
      workflows: workflows.length,
      declaration_checklists: declarationChecklists.length,
      exit_checklists: declarationExitChecklists.length,
      permits: permits.length,
      case_exit_operations: caseExitOperations.length,
      audit_events: auditEvents.length,
      file_manager_files: fileManagerFiles.length,
      customs_documents: documents.customs.length,
      shipment_documents: documents.shipment.length,
      registration_orders: registrationOrders.length,
    },
    shipments,
    cases,
    declarations,
    workflows,
    declaration_checklists: declarationChecklists,
    exit_checklists: declarationExitChecklists,
    permits,
    case_exit_operations: caseExitOperations,
    workflow_events: workflowEvents,
    audit_events: auditEvents,
    documents: { ...documents, file_manager: fileManagerFiles },
    registration_orders: registrationOrders.map(row => ({
      ...row,
      is_closed: Boolean(row.is_closed),
    })),
    warnings,
  });
};
