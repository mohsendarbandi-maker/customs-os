-- Migration 0013: local-first PDF Studio recognition patterns on Cloudflare D1.
-- This stores only derived text/layout features, never the source PDF or page images.
-- Existing File Manager binary locations and records are not changed.
CREATE TABLE IF NOT EXISTS pdf_document_recognition_samples (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  document_type TEXT NOT NULL CHECK (length(trim(document_type)) BETWEEN 2 AND 120),
  sample_name TEXT NOT NULL CHECK (length(trim(sample_name)) BETWEEN 1 AND 180),
  source_filename TEXT NOT NULL CHECK (length(trim(source_filename)) BETWEEN 1 AND 180),
  source_mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  sample_hash TEXT NOT NULL CHECK (length(sample_hash) = 64),
  page_count INTEGER NOT NULL CHECK (page_count BETWEEN 1 AND 100),
  features_json TEXT NOT NULL CHECK (json_valid(features_json)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS pdf_document_recognition_samples_org_type_hash_idx
  ON pdf_document_recognition_samples (organization_id, document_type, sample_hash)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS pdf_document_recognition_samples_org_created_idx
  ON pdf_document_recognition_samples (organization_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
