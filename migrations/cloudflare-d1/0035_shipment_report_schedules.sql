-- Configurable shipment report delivery schedules. Existing destinations stay untouched.
CREATE TABLE IF NOT EXISTS messenger_worker_shipment_report_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  messenger_chat_id TEXT NOT NULL REFERENCES messenger_worker_chats(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  report_type TEXT NOT NULL CHECK (report_type IN (
    'one_shipment','company_active','company_today','today_activity',
    'all_active','company_overview','milestone_board'
  )),
  client_id TEXT,
  shipment_id TEXT,
  send_time TEXT NOT NULL CHECK (length(send_time)=5 AND substr(send_time,3,1)=':'),
  timezone TEXT NOT NULL DEFAULT 'Asia/Tehran' CHECK (timezone='Asia/Tehran'),
  options_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(options_json) AND json_type(options_json)='object'),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS messenger_worker_shipment_report_schedules_due_idx
  ON messenger_worker_shipment_report_schedules(enabled,send_time,organization_id);

CREATE INDEX IF NOT EXISTS messenger_worker_shipment_report_schedules_destination_idx
  ON messenger_worker_shipment_report_schedules(messenger_chat_id,enabled);

CREATE TABLE IF NOT EXISTS messenger_worker_shipment_report_schedule_runs (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES messenger_worker_shipment_report_schedules(id) ON DELETE CASCADE,
  report_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending','sent','failed','skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count>=0),
  external_message_ids TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(external_message_ids) AND json_type(external_message_ids)='array'),
  error_code TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(schedule_id,report_date)
);

CREATE INDEX IF NOT EXISTS messenger_worker_shipment_report_schedule_runs_retry_idx
  ON messenger_worker_shipment_report_schedule_runs(status,updated_at)
  WHERE status<>'sent';
