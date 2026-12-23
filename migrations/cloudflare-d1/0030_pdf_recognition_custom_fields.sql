-- D3: organization-scoped custom field definitions for PDF recognition training.
CREATE TABLE IF NOT EXISTS pdf_document_recognition_custom_fields (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  document_type TEXT NOT NULL,
  field_key TEXT NOT NULL,
  display_label TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (length(display_label) BETWEEN 1 AND 100),
  CHECK (field_key GLOB 'custom_*')
);

CREATE UNIQUE INDEX IF NOT EXISTS pdf_recognition_custom_fields_org_type_key_idx
  ON pdf_document_recognition_custom_fields (organization_id, document_type, field_key);

CREATE UNIQUE INDEX IF NOT EXISTS pdf_recognition_custom_fields_org_type_label_idx
  ON pdf_document_recognition_custom_fields (organization_id, document_type, lower(display_label))
  WHERE deleted_at IS NULL;

INSERT INTO d1_migrations (name)
SELECT '0030_pdf_recognition_custom_fields.sql'
WHERE NOT EXISTS (
  SELECT 1 FROM d1_migrations WHERE name = '0030_pdf_recognition_custom_fields.sql'
);
