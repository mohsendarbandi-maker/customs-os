-- File Manager binary verification ledger.
-- This stores audit results only; the actual file bytes remain in their current archive.
-- Additive: existing file_manager_files and document records are not modified.

CREATE TABLE IF NOT EXISTS file_manager_binary_audit_runs (
  run_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  max_bytes INTEGER NOT NULL CHECK (max_bytes > 0),
  reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS file_manager_binary_verification (
  run_id TEXT NOT NULL,
  file_manager_file_id TEXT NOT NULL,
  path_type TEXT NOT NULL,
  source_backend TEXT NOT NULL,
  status TEXT NOT NULL,
  source_size_bytes INTEGER,
  telegram_size_bytes INTEGER,
  downloaded_bytes INTEGER,
  sha256 TEXT,
  retrievable INTEGER NOT NULL DEFAULT 0 CHECK (retrievable IN (0,1)),
  size_matches INTEGER CHECK (size_matches IN (0,1)),
  error_code TEXT,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (run_id,file_manager_file_id),
  FOREIGN KEY (run_id) REFERENCES file_manager_binary_audit_runs(run_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS file_manager_binary_verification_run_status_idx
  ON file_manager_binary_verification (run_id,status);

CREATE INDEX IF NOT EXISTS file_manager_binary_verification_file_idx
  ON file_manager_binary_verification (file_manager_file_id,checked_at DESC);
