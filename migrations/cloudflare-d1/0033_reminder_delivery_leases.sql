-- Add durable claim/lease metadata for the D1 reminder delivery worker.
-- Existing delivery rows and their status/attempt history are preserved unchanged.
-- Legacy Supabase sender remains authoritative until the D1 sender and VAPID handoff
-- pass parity tests and an explicitly approved production cutover.
ALTER TABLE reminder_deliveries ADD COLUMN lease_token TEXT;
ALTER TABLE reminder_deliveries ADD COLUMN lease_expires_at TEXT;
ALTER TABLE reminder_deliveries ADD COLUMN next_attempt_at TEXT;
ALTER TABLE reminder_deliveries ADD COLUMN last_attempt_at TEXT;
ALTER TABLE reminder_deliveries ADD COLUMN updated_at TEXT;

CREATE INDEX idx_reminder_deliveries_claim
  ON reminder_deliveries(status, next_attempt_at, lease_expires_at, fire_at);
