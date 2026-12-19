export interface ClientDocumentsStatement {
  bind(...values: unknown[]): ClientDocumentsStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface ClientDocumentsDatabase {
  prepare(sql: string): ClientDocumentsStatement;
}

export interface ClientDocumentsProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, private',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});

const fail = (error: string, status: number) => json({ ok: false, error }, status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};

export const handleClientDocumentsApi = async (
  request: Request,
  db: ClientDocumentsDatabase,
  url: URL,
  profile: ClientDocumentsProfile,
): Promise<Response> => {
  if (!profile.is_active || !profile.organization_id) return fail('FORBIDDEN', 403);
  if (!sameOrigin(request, url)) return fail('ORIGIN_FORBIDDEN', 403);

  const listMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/documents$/);
  const archiveMatch = url.pathname.match(/^\/api\/clients\/([^/]+)\/documents\/([^/]+)\/archive$/);
  if (!listMatch && !archiveMatch) return fail('NOT_FOUND', 404);

  let clientId: string;
  try { clientId = decodeURIComponent((listMatch || archiveMatch)![1]); }
  catch { return fail('INVALID_CLIENT_ID', 400); }

  try {
    const client = await db.prepare(
      'SELECT id FROM clients WHERE id=? AND organization_id=? LIMIT 1',
    ).bind(clientId, profile.organization_id).first<{ id: string }>();
    if (!client) return fail('CLIENT_NOT_FOUND', 404);

    if (listMatch && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,original_name,display_name,storage_path,mime_type,size_bytes,storage_backend,' +
        'file_asset_id,folder_id,is_archived,created_at,' +
        '(SELECT json_extract(f.metadata,\'$.pageSelections.\"client-documents\"\') FROM file_manager_files f ' +
        'WHERE f.organization_id=customs_documents.organization_id AND f.customs_document_id=customs_documents.id ' +
        'AND COALESCE(f.file_asset_id,json_extract(f.metadata,\'$.legacyArchiveFileAssetId\')) IS NOT NULL ' +
        'ORDER BY CASE WHEN COALESCE(f.is_archived,0)=0 THEN 0 ELSE 1 END,f.created_at DESC LIMIT 1) AS client_document_page_selection ' +
        'FROM customs_documents ' +
        'WHERE organization_id=? AND client_id=? AND shipment_id IS NULL AND COALESCE(is_archived,0)=0 ' +
        'ORDER BY created_at DESC,id DESC LIMIT 500',
      ).bind(profile.organization_id, clientId).all();
      return json({ ok: true, items: rows.results, total: rows.results.length });
    }

    if (archiveMatch && request.method === 'POST') {
      if (!['owner', 'admin', 'broker'].includes(profile.role)) return fail('FORBIDDEN', 403);
      let documentId: string;
      try { documentId = decodeURIComponent(archiveMatch[2]); }
      catch { return fail('INVALID_DOCUMENT_ID', 400); }
      const now = new Date().toISOString();
      const updated = await db.prepare(
        'UPDATE customs_documents SET is_archived=1,archived_at=?,archived_by=?,archive_reason=? ' +
        'WHERE id=? AND organization_id=? AND client_id=? AND shipment_id IS NULL AND COALESCE(is_archived,0)=0',
      ).bind(now, profile.id, 'Archived from client document manager', documentId, profile.organization_id, clientId).run();
      if (!updated.meta?.changes) return fail('DOCUMENT_NOT_FOUND_OR_ALREADY_ARCHIVED', 404);
      await db.prepare(
        'UPDATE file_manager_files SET is_archived=1 WHERE organization_id=? AND customs_document_id=?',
      ).bind(profile.organization_id, documentId).run();
      return json({ ok: true, archived: true, id: documentId });
    }

    return fail('METHOD_NOT_ALLOWED', 405);
  } catch {
    return fail('CLIENT_DOCUMENTS_API_NOT_READY', 503);
  }
};
