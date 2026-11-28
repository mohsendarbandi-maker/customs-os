export interface ShipmentDocumentsStatement {
  bind(...values: unknown[]): ShipmentDocumentsStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
export interface ShipmentDocumentsDatabase {
  prepare(sql: string): ShipmentDocumentsStatement;
}
export interface ShipmentDocumentsProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

const BASE = '/api/shipments/';
const ALLOWED_ROLES = new Set(['owner', 'admin', 'broker', 'warehouse']);
const json = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: { 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' },
});
const fail = (error: string, status: number) => json({ ok: false, error }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const getShipmentId = (pathname: string) => {
  if (!pathname.startsWith(BASE) || !pathname.endsWith('/documents')) return null;
  const raw = pathname.slice(BASE.length, -'/documents'.length);
  if (!raw || raw.includes('/')) return null;
  try {
    const id = decodeURIComponent(raw);
    return id && id.length <= 128 && !id.includes('/') ? id : null;
  } catch {
    return null;
  }
};

const parseArray = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

export const handleShipmentDocumentsApi = async (
  request: Request,
  db: ShipmentDocumentsDatabase,
  url: URL,
  profile: ShipmentDocumentsProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.id || !profile.organization_id || !ALLOWED_ROLES.has(profile.role)) {
    return fail('FORBIDDEN', 403);
  }
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);
  const shipmentId = getShipmentId(url.pathname);
  if (!shipmentId) return fail('NOT_FOUND', 404);
  if (request.method !== 'GET') return fail('METHOD_NOT_ALLOWED', 405);

  try {
    const shipment = await db.prepare(
      'SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1',
    ).bind(shipmentId, profile.organization_id).first<{ id: string }>();
    if (!shipment) return fail('SHIPMENT_NOT_FOUND', 404);

    const rows = await db.prepare(
      'SELECT d.id,d.organization_id,d.shipment_id,d.uploaded_by,d.document_name,d.original_file_name,' +
      'd.storage_path,d.mime_type,d.file_size_bytes,d.created_at,d.updated_at,d.extraction_status,' +
      'd.extraction_error,d.extraction_started_at,d.extraction_completed_at,d.is_archived,d.archived_at,' +
      'd.archived_by,d.archive_reason,d.storage_backend,d.file_asset_id,d.folder_id,d.telegram_message_id,' +
      'd.telegram_archive_requested,d.document_type,d.document_number,d.issue_date,d.issue_date_shamsi,' +
      'd.invoice_amount,d.invoice_currency,d.operation_sections,d.tags,f.id AS file_manager_file_id,' +
      'f.is_archived AS file_manager_is_archived ' +
      'FROM shipment_documents d ' +
      'LEFT JOIN file_manager_files f ON f.shipment_document_id=d.id AND f.organization_id=d.organization_id ' +
      'WHERE d.shipment_id=? AND d.organization_id=? AND COALESCE(d.is_archived,0)=0 ' +
      'ORDER BY d.created_at DESC,d.id DESC LIMIT 500',
    ).bind(shipmentId, profile.organization_id).all<Record<string, unknown>>();

    const documents = rows.results.map(row => ({
      ...row,
      file_size_bytes: Number(row.file_size_bytes || 0),
      is_archived: Boolean(row.is_archived),
      telegram_archive_requested: Boolean(row.telegram_archive_requested),
      operation_sections: parseArray(row.operation_sections),
      tags: parseArray(row.tags),
      file_manager_is_archived: row.file_manager_is_archived == null ? null : Boolean(row.file_manager_is_archived),
    }));
    return json({
      ok: true,
      shipment_id: shipmentId,
      documents,
      total: documents.length,
      dataScope: 'authenticated_organization_only',
    });
  } catch {
    return fail('SHIPMENT_DOCUMENTS_UNAVAILABLE', 503);
  }
};
