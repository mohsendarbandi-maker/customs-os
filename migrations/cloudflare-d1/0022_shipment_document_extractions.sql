-- 0022: preserve structured AI/document extraction results in D1.
-- Embeddings are intentionally excluded; this table stores the source-linked extracted fields.
CREATE TABLE IF NOT EXISTS shipment_document_extractions (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  document_id TEXT,
  field_key TEXT NOT NULL,
  field_label TEXT,
  extracted_value TEXT,
  source_text TEXT,
  confidence REAL,
  page_number INTEGER,
  extraction_method TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipment_document_extractions_org_shipment
  ON shipment_document_extractions(organization_id, shipment_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipment_document_extractions_field
  ON shipment_document_extractions(organization_id, shipment_id, document_id, field_key);
