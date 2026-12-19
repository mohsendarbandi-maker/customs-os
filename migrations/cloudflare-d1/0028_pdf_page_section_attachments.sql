-- PDF page-to-section attachment metadata.
-- Additive only: creates new tables/indexes; does not alter or delete existing data.
-- page_indexes_json stores zero-based indexes in the immutable original file.
-- Detaching an attachment is a soft state change; the source file is never deleted.
CREATE TABLE IF NOT EXISTS file_page_section_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  original_file_asset_id TEXT NOT NULL,
  derived_file_asset_id TEXT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('shipment','document')),
  entity_id TEXT NOT NULL,
  section_key TEXT NOT NULL,
  document_type TEXT NOT NULL,
  page_indexes_json TEXT NOT NULL
    CHECK (json_valid(page_indexes_json) AND json_type(page_indexes_json) = 'array'),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  detached_at TEXT
);

CREATE INDEX IF NOT EXISTS file_page_section_attachments_original_idx
  ON file_page_section_attachments(organization_id, original_file_asset_id, created_at);

CREATE INDEX IF NOT EXISTS file_page_section_attachments_entity_idx
  ON file_page_section_attachments(organization_id, entity_type, entity_id, section_key);

CREATE INDEX IF NOT EXISTS file_page_section_attachments_active_idx
  ON file_page_section_attachments(organization_id, original_file_asset_id, entity_type, entity_id)
  WHERE detached_at IS NULL;
