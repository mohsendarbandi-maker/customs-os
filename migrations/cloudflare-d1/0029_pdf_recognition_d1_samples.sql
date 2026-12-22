-- Step D1: make PDF recognition training samples Cloudflare D1-native.
-- Stores only anonymized text/layout features and normalized page mappings, never document binaries.
ALTER TABLE pdf_document_recognition_samples
  ADD COLUMN masking_applied INTEGER NOT NULL DEFAULT 0
  CHECK (masking_applied IN (0, 1));

CREATE TABLE IF NOT EXISTS pdf_document_recognition_field_mappings (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  sample_id TEXT NOT NULL,
  document_type TEXT NOT NULL,
  field_key TEXT NOT NULL,
  page_number INTEGER NOT NULL CHECK (page_number BETWEEN 1 AND 100),
  x REAL NOT NULL CHECK (x >= 0 AND x < 1),
  y REAL NOT NULL CHECK (y >= 0 AND y < 1),
  width REAL NOT NULL CHECK (width > 0 AND width <= 1),
  height REAL NOT NULL CHECK (height > 0 AND height <= 1),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (x + width <= 1.000001),
  CHECK (y + height <= 1.000001),
  FOREIGN KEY (sample_id) REFERENCES pdf_document_recognition_samples(id)
);

CREATE INDEX IF NOT EXISTS pdf_recognition_mappings_org_type_field_idx
  ON pdf_document_recognition_field_mappings (organization_id, document_type, field_key);

CREATE INDEX IF NOT EXISTS pdf_recognition_mappings_org_sample_idx
  ON pdf_document_recognition_field_mappings (organization_id, sample_id);

INSERT INTO d1_migrations (name)
SELECT '0029_pdf_recognition_d1_samples.sql'
WHERE NOT EXISTS (
  SELECT 1 FROM d1_migrations WHERE name = '0029_pdf_recognition_d1_samples.sql'
);
