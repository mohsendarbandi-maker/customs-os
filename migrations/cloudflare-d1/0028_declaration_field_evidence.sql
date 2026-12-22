-- Step C1: additive source evidence and field verification records.
-- Intentionally stores metadata and quoted snippets only; never stores document binaries.
CREATE TABLE IF NOT EXISTS declaration_field_evidence (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  declaration_id TEXT,
  document_id TEXT,
  document_source TEXT NOT NULL CHECK (document_source IN ('shipment_documents', 'customs_documents')),
  field_key TEXT NOT NULL,
  extracted_value TEXT NOT NULL DEFAULT '',
  quoted_text TEXT NOT NULL DEFAULT '',
  page_number INTEGER CHECK (page_number IS NULL OR page_number > 0),
  bounding_box_json TEXT,
  source_method TEXT NOT NULL CHECK (source_method IN ('pdf_text', 'ocr_word_box', 'manual')),
  provider TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending', 'confirmed', 'edited', 'no_source')),
  confirmed_value TEXT,
  confirmed_by TEXT,
  confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (
    (verification_status = 'no_source' AND document_id IS NULL AND page_number IS NULL)
    OR (verification_status <> 'no_source' AND document_id IS NOT NULL AND page_number IS NOT NULL)
  ),
  CHECK (
    (verification_status IN ('confirmed', 'edited') AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    OR verification_status IN ('pending', 'no_source')
  )
);

CREATE INDEX IF NOT EXISTS idx_declaration_field_evidence_shipment_field
  ON declaration_field_evidence (organization_id, shipment_id, field_key);

CREATE INDEX IF NOT EXISTS idx_declaration_field_evidence_document_page
  ON declaration_field_evidence (organization_id, document_id, page_number);

CREATE INDEX IF NOT EXISTS idx_declaration_field_evidence_status
  ON declaration_field_evidence (organization_id, shipment_id, verification_status);
