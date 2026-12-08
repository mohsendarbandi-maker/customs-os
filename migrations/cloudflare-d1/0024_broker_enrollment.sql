-- Broker self-enrollment. Tokens are stored only as SHA-256 hashes.
CREATE TABLE IF NOT EXISTS customs_os_broker_enrollments (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  broker_user_id TEXT NOT NULL,
  email_normalized TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_broker_enrollments_broker_active
  ON customs_os_broker_enrollments (broker_user_id, consumed_at, expires_at);

CREATE TABLE IF NOT EXISTS customs_os_broker_enrollment_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
