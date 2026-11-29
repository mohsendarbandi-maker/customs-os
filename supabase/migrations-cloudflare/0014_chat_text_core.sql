-- Migration 0014: text-only organizational chat core on Cloudflare D1.
-- Additive only. Legacy Supabase chat tables and data are not modified.
-- Attachments, realtime, push, external messengers and voice are not part of this schema.

CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('direct','group')),
  title TEXT,
  created_by TEXT NOT NULL,
  client_uuid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (type <> 'group' OR (title IS NOT NULL AND length(trim(title)) BETWEEN 1 AND 160)),
  CHECK (type <> 'direct' OR title IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_conversations_creator_client_uuid_idx
  ON chat_conversations (organization_id,created_by,client_uuid);
CREATE INDEX IF NOT EXISTS chat_conversations_org_updated_idx
  ON chat_conversations (organization_id,updated_at DESC,id DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS chat_conversation_members (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('creator','admin','member')),
  joined_at TEXT NOT NULL,
  left_at TEXT,
  last_read_at TEXT,
  muted_until TEXT,
  UNIQUE (conversation_id,user_id)
);
CREATE INDEX IF NOT EXISTS chat_members_org_user_active_idx
  ON chat_conversation_members (organization_id,user_id,conversation_id) WHERE left_at IS NULL;

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE RESTRICT,
  sender_id TEXT NOT NULL,
  client_uuid TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type = 'text'),
  body TEXT,
  reply_to_message_id TEXT REFERENCES chat_messages(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT,
  CHECK (body IS NULL OR length(body) <= 8000),
  CHECK (deleted_at IS NOT NULL OR (body IS NOT NULL AND length(trim(body)) > 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_messages_idempotency_idx
  ON chat_messages (organization_id,conversation_id,sender_id,client_uuid);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_cursor_idx
  ON chat_messages (organization_id,conversation_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS chat_messages_sender_created_idx
  ON chat_messages (organization_id,sender_id,created_at DESC);
