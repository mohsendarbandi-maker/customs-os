-- Move the existing single-owner credential into a per-user table without deleting
-- or modifying the legacy singleton. INSERT OR IGNORE makes this migration repeatable.
CREATE TABLE IF NOT EXISTS customs_admin_user_credentials (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  verifier TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO customs_admin_user_credentials (user_id, email, verifier)
SELECT user_id, email, verifier
FROM customs_admin_credentials
WHERE user_id IS NOT NULL AND email IS NOT NULL AND verifier IS NOT NULL;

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
