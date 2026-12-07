-- Cloudflare-native chat schema v2.
-- The original chat_* tables are intentionally preserved and untouched.
-- All new API records live in chat_v2_* so this migration is additive and reversible.
ALTER TABLE profiles ADD COLUMN phone TEXT;
ALTER TABLE profiles ADD COLUMN client_id TEXT;

CREATE TABLE IF NOT EXISTS chat_v2_conversations (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('direct','group','company_channel','related','shared_company')),
  title TEXT,
  created_by TEXT NOT NULL,
  client_uuid TEXT,
  related_type TEXT,
  related_id TEXT,
  shared_with_organization_id TEXT,
  org_connection_id TEXT,
  parent_conversation_id TEXT,
  hierarchy_kind TEXT NOT NULL DEFAULT 'regular' CHECK (hierarchy_kind IN ('regular','owner_group','shipment_group')),
  cargo_owner_id TEXT,
  shipment_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (type NOT IN ('group','company_channel','shared_company') OR (title IS NOT NULL AND length(trim(title)) BETWEEN 1 AND 160))
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_v2_conversation_idempotency
  ON chat_v2_conversations(organization_id,created_by,client_uuid)
  WHERE client_uuid IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_v2_direct_pair
  ON chat_v2_conversations(organization_id,id)
  WHERE type='direct' AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_v2_owner_group_unique
  ON chat_v2_conversations(organization_id,cargo_owner_id)
  WHERE hierarchy_kind='owner_group' AND cargo_owner_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_v2_shipment_group_unique
  ON chat_v2_conversations(organization_id,shipment_id)
  WHERE hierarchy_kind='shipment_group' AND shipment_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS chat_v2_conversations_org_updated
  ON chat_v2_conversations(organization_id,updated_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS chat_v2_members (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('creator','admin','member')),
  joined_at TEXT NOT NULL,
  left_at TEXT,
  deleted_at TEXT,
  last_read_at TEXT,
  muted_until TEXT,
  UNIQUE(conversation_id,user_id)
);
CREATE INDEX IF NOT EXISTS chat_v2_members_user_scope
  ON chat_v2_members(organization_id,user_id,left_at,deleted_at,conversation_id);

CREATE TABLE IF NOT EXISTS chat_v2_messages (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  sender_id TEXT,
  client_uuid TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text','file','voice','system')),
  body TEXT,
  reply_to_message_id TEXT,
  forwarded_from_message_id TEXT,
  thread_root_message_id TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'sent' CHECK(delivery_status IN ('sending','sent','delivered','read','failed','queued')),
  external_platform TEXT,
  external_connection_id TEXT,
  external_chat_id TEXT,
  external_message_id TEXT,
  external_sender_id TEXT,
  external_sender_name TEXT,
  edited_at TEXT,
  deleted_at TEXT,
  deleted_for_all_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(body IS NULL OR length(body)<=8000)
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_v2_message_idempotency
  ON chat_v2_messages(organization_id,conversation_id,sender_id,client_uuid);
CREATE INDEX IF NOT EXISTS chat_v2_messages_page
  ON chat_v2_messages(organization_id,conversation_id,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS chat_v2_attachments (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  storage_provider TEXT NOT NULL DEFAULT 'telegram',
  storage_path TEXT NOT NULL,
  archive_file_id TEXT,
  archive_message_id TEXT,
  archive_chat_id TEXT,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes>=0),
  duration_seconds REAL,
  waveform_json TEXT,
  thumbnail_path TEXT,
  security_status TEXT NOT NULL DEFAULT 'pending',
  security_checked_at TEXT,
  security_error TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS chat_v2_attachments_message
  ON chat_v2_attachments(organization_id,message_id,deleted_at);

CREATE TABLE IF NOT EXISTS chat_v2_receipts (
  organization_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'delivered' CHECK(status IN ('delivered','read')),
  delivered_at TEXT,
  read_at TEXT,
  played_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(message_id,user_id)
);
CREATE INDEX IF NOT EXISTS chat_v2_receipts_message
  ON chat_v2_receipts(organization_id,message_id);

CREATE TABLE IF NOT EXISTS chat_v2_mentions (
  organization_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  mentioned_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(message_id,mentioned_user_id)
);

CREATE TABLE IF NOT EXISTS chat_v2_reactions (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL CHECK(length(emoji)<=16),
  created_at TEXT NOT NULL,
  UNIQUE(message_id,user_id,emoji)
);
CREATE TABLE IF NOT EXISTS chat_v2_pins (
  organization_id TEXT NOT NULL,
  message_id TEXT PRIMARY KEY NOT NULL,
  pinned_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_v2_user_states (
  organization_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  starred_at TEXT,
  deleted_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(message_id,user_id)
);
CREATE TABLE IF NOT EXISTS chat_v2_focus (
  organization_id TEXT NOT NULL,
  user_id TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_v2_org_connections (
  id TEXT PRIMARY KEY NOT NULL,
  source_organization_id TEXT NOT NULL,
  target_organization_id TEXT NOT NULL,
  relationship_type TEXT NOT NULL DEFAULT 'business_partner',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','cancelled','rejected')),
  requested_by TEXT NOT NULL,
  accepted_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(source_organization_id<>target_organization_id)
);
CREATE INDEX IF NOT EXISTS chat_v2_org_connections_source
  ON chat_v2_org_connections(source_organization_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS chat_v2_org_connections_target
  ON chat_v2_org_connections(target_organization_id,status,created_at DESC);
