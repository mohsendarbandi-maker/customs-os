-- Migration 0010: temporary staging admin login lockout.
-- Additive only; existing attempt rows remain intact.
-- After five failures in the rolling 10-minute window, the source IP is
-- temporarily locked for 15 minutes. No existing rows or credentials are removed.
ALTER TABLE customs_admin_login_attempts ADD COLUMN locked_until TEXT;

CREATE INDEX IF NOT EXISTS customs_admin_login_attempts_locked_until_idx
  ON customs_admin_login_attempts(locked_until);
