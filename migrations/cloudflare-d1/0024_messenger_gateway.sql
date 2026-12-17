-- Additive D1-only messenger gateway storage. Existing tables are not modified.
CREATE TABLE IF NOT EXISTS messenger_channels (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, platform)
);
CREATE TABLE IF NOT EXISTS messenger_webhook_events (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',
  received_at TEXT NOT NULL,
  UNIQUE (platform, provider_event_id)
);
CREATE TABLE IF NOT EXISTS messenger_inbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  channel_id TEXT NOT NULL,
  provider_update_id TEXT NOT NULL,
  provider_message_id TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  chat_type TEXT NOT NULL,
  sender_id TEXT,
  sender_name TEXT,
  message_text TEXT NOT NULL DEFAULT '',
  media_json TEXT,
  raw_json TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE (platform, provider_update_id)
);
CREATE INDEX IF NOT EXISTS idx_messenger_inbox_org_received ON messenger_inbox (organization_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_messenger_inbox_chat ON messenger_inbox (organization_id, platform, external_chat_id, received_at DESC);
CREATE TABLE IF NOT EXISTS messenger_chat_routes (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  external_chat_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  chat_type TEXT NOT NULL DEFAULT 'unknown',
  purpose TEXT NOT NULL CHECK (purpose IN ('inbox','file_archive','daily_report','shipment_notifications','shipment')),
  conversation_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, platform, external_chat_id)
);
CREATE TABLE IF NOT EXISTS messenger_delivery_outbox (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  external_chat_id TEXT NOT NULL,
  message_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','retry','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  provider_message_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messenger_outbox_pending ON messenger_delivery_outbox (status, created_at);
CREATE TABLE IF NOT EXISTS messenger_daily_reports (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  report_date TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_message_id TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE (organization_id, platform, external_chat_id, report_date)
);
CREATE TABLE IF NOT EXISTS messenger_file_archive (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  provider_message_id TEXT NOT NULL,
  provider_file_id TEXT NOT NULL,
  file_unique_id TEXT,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER,
  media_type TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  archived_at TEXT NOT NULL,
  UNIQUE (platform, provider_file_id)
);
CREATE INDEX IF NOT EXISTS idx_messenger_archive_org_date ON messenger_file_archive (organization_id, archived_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_v2_external_message_unique
  ON chat_v2_messages (organization_id, external_connection_id, external_chat_id, external_message_id)
  WHERE external_connection_id IS NOT NULL
    AND external_chat_id IS NOT NULL
    AND external_message_id IS NOT NULL;
