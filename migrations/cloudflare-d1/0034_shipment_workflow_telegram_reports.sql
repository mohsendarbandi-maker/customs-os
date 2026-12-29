-- Separate opt-in for the HTML-style shipment workflow report.
-- Existing daily-report targets remain unchanged (default disabled).
ALTER TABLE messenger_worker_chats
  ADD COLUMN shipment_report_enabled INTEGER NOT NULL DEFAULT 0
  CHECK (shipment_report_enabled IN (0,1));

-- One report per destination, shipment and Tehran report date.
-- This table records delivery attempts only; operational checklists remain read-only.
CREATE TABLE IF NOT EXISTS messenger_worker_shipment_report_runs (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  messenger_chat_id TEXT NOT NULL REFERENCES messenger_worker_chats(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  shipment_id TEXT NOT NULL,
  report_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending','sent','failed','skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  external_message_id TEXT,
  report_snapshot TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (messenger_chat_id,shipment_id,report_date)
);

CREATE INDEX IF NOT EXISTS messenger_worker_shipment_report_runs_retry_idx
  ON messenger_worker_shipment_report_runs(status,updated_at)
  WHERE status <> 'sent';

CREATE INDEX IF NOT EXISTS messenger_worker_shipment_report_chats_idx
  ON messenger_worker_chats(organization_id,purpose,shipment_report_enabled,enabled);
