export type PortableFolderRow = {
  id: string; parent_id: string | null; folder_key: string; folder_type: string;
  display_name: string; client_id: string | null; shipment_id: string | null;
  customs_office_id: string | null; is_system: boolean; created_at: string;
};
export type PortableFileRow = {
  id: string; folder_id: string; shipment_id: string | null; client_id: string | null;
  file_asset_id: string | null; original_name: string; mime_type: string; size_bytes: number;
  external_message_id: string | null; document_type: string; tags: string[];
  metadata: Record<string, unknown>; shipment_document_id: string | null;
  customs_document_id: string | null; storage_path: string | null;
  operation_sections: string[]; is_archived: boolean; created_at: string;
};
export type PortableSyncProgress = {
  phase: string; percent: number; currentItem: string; foldersCreated: number;
  downloaded: number; uploaded: number; identical: number; metadataWritten: number;
  bytesSaved: number; failed: number; conflicts: number; oversized: number;
};
export type PortableSyncInputFile = { file: File; relativePath: string };
export type PortableSyncResult = {
  uploaded: number; downloaded: number; identical: number; conflicts: number;
  oversized: number; failed: number; foldersCreated: number; metadataWritten: number;
  bytes: number; failures: string[]; archive: Uint8Array | null;
};
type ProgressCallback = (progress: PortableSyncProgress) => void;
type GetFileBlob = (file: PortableFileRow) => Promise<Blob>;

function unavailable(onProgress: ProgressCallback): PortableSyncResult {
  const message = 'همگام‌سازی کامل سازمان و بسته ZIP در حال انتقال به Cloudflare است.';
  onProgress({
    phase: 'در حال انتقال به Cloudflare', percent: 0, currentItem: message,
    foldersCreated: 0, downloaded: 0, uploaded: 0, identical: 0,
    metadataWritten: 0, bytesSaved: 0, failed: 1, conflicts: 0, oversized: 0,
  });
  return {
    uploaded: 0, downloaded: 0, identical: 0, conflicts: 0, oversized: 0,
    failed: 1, foldersCreated: 0, metadataWritten: 0, bytes: 0,
    failures: [message], archive: null,
  };
}
export async function exportPortableOrganization(
  _organizationId: string, _getFileBlob: GetFileBlob, onProgress: ProgressCallback,
): Promise<PortableSyncResult> { return unavailable(onProgress); }
export async function importPortableOrganizationFiles(
  _organizationId: string, _ownerRootName: string, _inputs: PortableSyncInputFile[],
  _getFileBlob: GetFileBlob, onProgress: ProgressCallback,
): Promise<PortableSyncResult> { return unavailable(onProgress); }
