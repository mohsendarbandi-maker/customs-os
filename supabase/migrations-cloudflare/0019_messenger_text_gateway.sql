CREATE TABLE IF NOT EXISTS messenger_connections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('telegram','bale')),
  display_name TEXT NOT NULL,
  encrypted_access_token TEXT NOT NULL,
  encrypted_webhook_secret TEXT NOT NULL,
  external_account_id TEXT,
  bot_username TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messenger_connections_org ON messenger_connections(organization_id, created_at);
CREATE TABLE IF NOT EXISTS messenger_chats (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES messenger_connections(id) ON DELETE CASCADE,
  external_chat_id TEXT NOT NULL,
  display_name TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(connection_id, external_chat_id)
);
CREATE INDEX IF NOT EXISTS idx_messenger_chats_org ON messenger_chats(organization_id, connection_id);
CREATE TABLE IF NOT EXISTS message_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  external_chat_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  message_type TEXT NOT NULL DEFAULT 'text',
  text_body TEXT,
  external_message_id TEXT,
  status TEXT NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_logs_org_created ON message_logs(organization_id, created_at DESC);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  external_update_id TEXT NOT NULL,
  received_at TEXT NOT NULL,
  UNIQUE(connection_id, external_update_id)
);
