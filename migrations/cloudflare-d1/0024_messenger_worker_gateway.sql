-- Worker-native Telegram/Bale gateway foundation.
-- Additive only: keeps the legacy Supabase export tables untouched and copies
-- connection/chat metadata. Bot credentials are NEVER copied into D1.
CREATE TABLE IF NOT EXISTS messenger_worker_connections (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  external_account_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  access_secret_name TEXT NOT NULL,
  webhook_secret_name TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, platform, external_account_id)
);

INSERT OR IGNORE INTO messenger_worker_connections (
  id, organization_id, platform, external_account_id, display_name,
  access_secret_name, webhook_secret_name, config_json, enabled,
  created_by, created_at, updated_at
)
SELECT
  id, organization_id, platform, external_account_id, display_name,
  'MESSENGER_' || upper(platform) || '_ACCESS_' || upper(replace(id, '-', '_')),
  'MESSENGER_' || upper(platform) || '_WEBHOOK_' || upper(replace(id, '-', '_')),
  COALESCE(config, '{}'), enabled, created_by, created_at, COALESCE(updated_at, created_at)
FROM legacy_messenger_connections
WHERE platform IN ('telegram','bale');

CREATE INDEX IF NOT EXISTS messenger_worker_connections_org_platform_idx
  ON messenger_worker_connections(organization_id, platform, enabled);

CREATE TABLE IF NOT EXISTS messenger_worker_chats (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  external_chat_id TEXT NOT NULL,
  chat_type TEXT NOT NULL DEFAULT 'unknown'
    CHECK (chat_type IN ('private','group','channel','business','unknown')),
  purpose TEXT NOT NULL DEFAULT 'inbox'
    CHECK (purpose IN ('inbox','file_archive','daily_report','shipment_notifications','shipment')),
  display_name TEXT,
  shipment_id TEXT,
  conversation_id TEXT,
  client_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (connection_id, external_chat_id)
);

INSERT OR IGNORE INTO messenger_worker_chats (
  id, organization_id, connection_id, external_chat_id, chat_type, purpose,
  display_name, shipment_id, conversation_id, client_id, enabled, created_at, updated_at
)
SELECT
  c.id, c.organization_id, c.connection_id, c.external_chat_id,
  COALESCE(c.chat_type, 'unknown'), COALESCE(c.purpose, 'inbox'),
  c.display_name, c.shipment_id, c.conversation_id, c.client_id,
  c.enabled, c.created_at, c.created_at
FROM legacy_messenger_chats c
JOIN messenger_worker_connections conn
  ON conn.id = c.connection_id AND conn.organization_id = c.organization_id;

CREATE INDEX IF NOT EXISTS messenger_worker_chats_org_purpose_idx
  ON messenger_worker_chats(organization_id, purpose, enabled);
CREATE INDEX IF NOT EXISTS messenger_worker_chats_conversation_idx
  ON messenger_worker_chats(organization_id, conversation_id)
  WHERE conversation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS messenger_worker_events (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','processing','processed','ignored','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_code TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  UNIQUE (connection_id, external_event_id, event_type)
);
CREATE INDEX IF NOT EXISTS messenger_worker_events_status_idx
  ON messenger_worker_events(status, received_at);

CREATE TABLE IF NOT EXISTS messenger_worker_messages (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  external_chat_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound','system')),
  message_type TEXT NOT NULL DEFAULT 'text',
  external_event_id TEXT,
  external_message_id TEXT,
  sender_external_id TEXT,
  sender_name TEXT,
  text_body TEXT,
  file_name TEXT,
  file_mime_type TEXT,
  file_size_bytes INTEGER,
  external_file_id TEXT,
  status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('queued','sending','sent','delivered','read','failed','unknown','received')),
  payload_summary TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE (connection_id, external_message_id, direction)
);
CREATE INDEX IF NOT EXISTS messenger_worker_messages_org_created_idx
  ON messenger_worker_messages(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messenger_worker_messages_chat_created_idx
  ON messenger_worker_messages(connection_id, external_chat_id, created_at DESC);

-- Preserve Telegram forum topic routing and daily-report idempotency state.
CREATE TABLE IF NOT EXISTS messenger_worker_archive_topics (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  external_chat_id TEXT NOT NULL,
  topic_key TEXT NOT NULL,
  client_id TEXT,
  topic_id INTEGER,
  topic_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  last_error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (connection_id, external_chat_id, topic_key)
);

INSERT OR IGNORE INTO messenger_worker_archive_topics (
  id,organization_id,connection_id,external_chat_id,topic_key,client_id,
  topic_id,topic_name,status,last_error_code,created_at,updated_at
)
SELECT t.id,t.organization_id,t.connection_id,t.external_chat_id,t.topic_key,t.client_id,
  t.topic_id,t.topic_name,COALESCE(t.status,'pending'),t.last_error_code,
  COALESCE(t.created_at,datetime('now')),COALESCE(t.updated_at,t.created_at,datetime('now'))
FROM legacy_messenger_archive_topics t
JOIN messenger_worker_connections c
  ON c.id=t.connection_id AND c.organization_id=t.organization_id;

CREATE INDEX IF NOT EXISTS messenger_worker_archive_topics_client_idx
  ON messenger_worker_archive_topics(organization_id,connection_id,client_id,status);

CREATE TABLE IF NOT EXISTS messenger_worker_report_runs (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  messenger_chat_id TEXT NOT NULL REFERENCES messenger_worker_chats(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  report_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  external_message_id TEXT,
  report_snapshot TEXT NOT NULL DEFAULT '{}',
  error_code TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (messenger_chat_id,report_date)
);

INSERT OR IGNORE INTO messenger_worker_report_runs (
  id,organization_id,messenger_chat_id,connection_id,report_date,status,attempt_count,
  external_message_id,report_snapshot,error_code,sent_at,created_at,updated_at
)
SELECT r.id,r.organization_id,r.messenger_chat_id,r.connection_id,r.report_date,
  CASE WHEN r.status IN ('sending','sent','failed') THEN r.status ELSE 'failed' END,
  COALESCE(r.attempt_count,0),r.external_message_id,COALESCE(r.report_snapshot,'{}'),
  r.error_code,r.sent_at,COALESCE(r.created_at,datetime('now')),COALESCE(r.updated_at,r.created_at,datetime('now'))
FROM legacy_messenger_report_runs r
JOIN messenger_worker_chats ch
  ON ch.id=r.messenger_chat_id AND ch.organization_id=r.organization_id
JOIN messenger_worker_connections c
  ON c.id=r.connection_id AND c.organization_id=r.organization_id;

CREATE INDEX IF NOT EXISTS messenger_worker_report_runs_retry_idx
  ON messenger_worker_report_runs(status,updated_at)
  WHERE status <> 'sent';

CREATE TABLE IF NOT EXISTS messenger_worker_delivery_outbox (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_worker_connections(id) ON DELETE CASCADE,
  messenger_chat_id TEXT NOT NULL REFERENCES messenger_worker_chats(id) ON DELETE CASCADE,
  chat_message_id TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sending','sent','failed','skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  external_message_id TEXT,
  last_error_code TEXT,
  next_attempt_at TEXT NOT NULL,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (messenger_chat_id,chat_message_id)
);

INSERT OR IGNORE INTO messenger_worker_delivery_outbox (
  id,organization_id,connection_id,messenger_chat_id,chat_message_id,external_chat_id,
  status,attempt_count,external_message_id,last_error_code,next_attempt_at,sent_at,created_at,updated_at
)
SELECT o.id,o.organization_id,o.connection_id,o.messenger_chat_id,o.chat_message_id,o.external_chat_id,
  CASE WHEN o.status IN ('queued','sending','sent','failed','skipped') THEN o.status ELSE 'failed' END,
  COALESCE(o.attempt_count,0),o.external_message_id,o.last_error_code,
  COALESCE(o.next_attempt_at,datetime('now')),o.sent_at,
  COALESCE(o.created_at,datetime('now')),COALESCE(o.updated_at,o.created_at,datetime('now'))
FROM legacy_messenger_delivery_outbox o
JOIN messenger_worker_chats ch
  ON ch.id=o.messenger_chat_id AND ch.organization_id=o.organization_id
JOIN messenger_worker_connections c
  ON c.id=o.connection_id AND c.organization_id=o.organization_id;

CREATE INDEX IF NOT EXISTS messenger_worker_delivery_outbox_retry_idx
  ON messenger_worker_delivery_outbox(status,next_attempt_at,created_at)
  WHERE attempt_count < 12;
