-- 0021: restore file asset identity and external Telegram locations in D1.
-- Metadata only; binary payloads remain in the existing Telegram archive.
CREATE TABLE IF NOT EXISTS file_assets (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes INTEGER,
  sha256 TEXT,
  source_platform TEXT,
  created_by TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_file_assets_org_created
  ON file_assets(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS file_locations (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  file_asset_id TEXT NOT NULL,
  connection_id TEXT,
  external_file_id TEXT,
  external_file_unique_id TEXT,
  external_chat_id TEXT,
  external_message_id TEXT,
  availability_status TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_file_locations_org_asset_status
  ON file_locations(organization_id, file_asset_id, availability_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_file_locations_external_id
  ON file_locations(organization_id, external_file_id);

-- Recover the historical asset reference stored in file metadata.
UPDATE file_manager_files
SET file_asset_id = json_extract(metadata, '$.legacyArchiveFileAssetId')
WHERE organization_id = 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd'
  AND file_asset_id IS NULL
  AND json_valid(metadata) = 1
  AND json_extract(metadata, '$.legacyArchiveFileAssetId') IS NOT NULL;
