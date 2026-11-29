-- Migration 0012: tenant-scoped operational reminders on Cloudflare D1.
-- Additive only. Existing operational and archive records are untouched.
-- Historical reminder rows were not part of the verified D1 import baseline.
CREATE TABLE IF NOT EXISTS operational_reminders (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  case_id TEXT,
  shipment_id TEXT,
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 240),
  notes TEXT,
  due_at TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')),
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('document','shipment','finance','other')),
  entity_type TEXT,
  entity_id TEXT,
  created_by TEXT NOT NULL,
  completed_at TEXT,
  completed_by TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','team')),
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0,1)),
  timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
  client_uuid TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS operational_reminders_org_client_uuid_idx
  ON operational_reminders (organization_id,created_by,client_uuid)
  WHERE client_uuid IS NOT NULL AND trim(client_uuid) <> '' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS operational_reminders_org_status_due_idx
  ON operational_reminders (organization_id,status,due_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS operational_reminders_org_creator_status_due_idx
  ON operational_reminders (organization_id,created_by,status,due_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS operational_reminders_org_case_created_idx
  ON operational_reminders (organization_id,case_id,created_at DESC) WHERE case_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS operational_reminders_org_shipment_created_idx
  ON operational_reminders (organization_id,shipment_id,created_at DESC) WHERE shipment_id IS NOT NULL;
