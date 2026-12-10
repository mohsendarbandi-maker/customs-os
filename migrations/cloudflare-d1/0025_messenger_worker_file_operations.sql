-- Idempotent file upload and cross-platform transfer receipts for the Messenger Worker.
CREATE TABLE IF NOT EXISTS messenger_worker_file_operations (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('upload','transfer','archive_document')),
  source_file_asset_id TEXT,
  source_connection_id TEXT,
  destination_connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  destination_chat_id TEXT NOT NULL,
  destination_file_asset_id TEXT,
  external_file_id TEXT,
  external_file_unique_id TEXT,
  external_message_id TEXT,
  file_name TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','receipt_recorded','succeeded','failed','reconcile_required')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error_code TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE (organization_id,idempotency_key)
);

CREATE INDEX IF NOT EXISTS messenger_worker_file_operations_retry_idx
  ON messenger_worker_file_operations(status,updated_at)
  WHERE status IN ('receipt_recorded','reconcile_required');
