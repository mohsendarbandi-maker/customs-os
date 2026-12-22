-- 0024: make organization-scoped PDF recognition samples safely upsertable.
-- Existing sample rows are preserved; delete actions are soft-delete only.
CREATE UNIQUE INDEX IF NOT EXISTS uq_pdf_recognition_samples_org_type_hash_active
  ON pdf_document_recognition_samples(organization_id, document_type, sample_hash)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pdf_recognition_samples_org_created_active
  ON pdf_document_recognition_samples(organization_id, created_at DESC)
  WHERE deleted_at IS NULL;
