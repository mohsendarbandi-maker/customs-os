-- Migration 0015: D1-backed administrator password verifier storage.
-- Additive only. This migration is prepared for review and MUST NOT be applied
-- automatically as part of this source change.
-- The local verifier generator supplies the email, profile user_id and verifier.

CREATE TABLE IF NOT EXISTS customs_admin_credentials (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  user_id TEXT NOT NULL UNIQUE,
  verifier TEXT NOT NULL CHECK (length(verifier) BETWEEN 1 AND 256),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES profiles(id)
    ON UPDATE RESTRICT
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS customs_admin_credentials_user_id_idx
  ON customs_admin_credentials(user_id);
