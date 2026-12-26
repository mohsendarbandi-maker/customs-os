-- Persist the customs-issued pre-declaration PDF review separately from Stage 2.
-- This table is additive; it does not alter shipment_customs_data or extraction evidence.
CREATE TABLE IF NOT EXISTS customs_pre_declaration_reviews (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  shipment_id TEXT NOT NULL,
  file_asset_id TEXT NOT NULL,
  document_name TEXT NOT NULL,
  extracted_values_json TEXT NOT NULL DEFAULT '{}',
  comparison_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  created_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customs_pre_declaration_reviews_shipment
  ON customs_pre_declaration_reviews (organization_id, shipment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customs_pre_declaration_reviews_asset
  ON customs_pre_declaration_reviews (organization_id, file_asset_id);

-- Keep approvals valid only for the exact saved Stage 2 snapshot they checked.
-- The trigger runs in the same D1 transaction as the Stage 2 data update.
CREATE TRIGGER IF NOT EXISTS trg_customs_pre_declaration_review_supersede
AFTER UPDATE ON shipment_customs_data
FOR EACH ROW
WHEN NEW.updated_at <> OLD.updated_at
BEGIN
  UPDATE customs_pre_declaration_reviews
  SET status='superseded', updated_at=NEW.updated_at
  WHERE organization_id=NEW.organization_id
    AND shipment_id=NEW.shipment_id
    AND status='approved';
END;
