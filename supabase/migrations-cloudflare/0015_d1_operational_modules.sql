-- 0015: consolidate operational modules on Cloudflare D1.
-- Additive schema changes only. No operational rows or files are deleted.
-- The account-id remap preserves the existing D1 password verifier and session hashes.

ALTER TABLE operational_reminders ADD COLUMN description TEXT;
ALTER TABLE operational_reminders ADD COLUMN due_precision TEXT;
ALTER TABLE operational_reminders ADD COLUMN source_key TEXT;
ALTER TABLE operational_reminders ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0;
ALTER TABLE operational_reminders ADD COLUMN assignee_id TEXT;
ALTER TABLE operational_reminders ADD COLUMN alarm_offsets_min TEXT;
ALTER TABLE operational_reminders ADD COLUMN recurrence_rule TEXT;
ALTER TABLE operational_reminders ADD COLUMN recurrence_until TEXT;
ALTER TABLE operational_reminders ADD COLUMN series_id TEXT;
ALTER TABLE operational_reminders ADD COLUMN occurrence_key TEXT;
ALTER TABLE operational_reminders ADD COLUMN snoozed_until TEXT;
ALTER TABLE operational_reminders ADD COLUMN snooze_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE operational_reminders ADD COLUMN tags TEXT;

CREATE TABLE IF NOT EXISTS reminder_checklist_items (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL,
  title TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reminder_checklist_reminder
  ON reminder_checklist_items(reminder_id, position, created_at);

CREATE TABLE IF NOT EXISTS reminder_deliveries (
  reminder_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  fire_at TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (reminder_id, user_id, fire_at)
);

CREATE INDEX IF NOT EXISTS idx_reminder_deliveries_user_fire
  ON reminder_deliveries(user_id, fire_at, status);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY,
  push_enabled INTEGER NOT NULL DEFAULT 0,
  quiet_start TEXT,
  quiet_end TEXT,
  morning_digest_time TEXT,
  default_offsets TEXT,
  overdue_nag_minutes INTEGER NOT NULL DEFAULT 1440,
  hide_content INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'Asia/Tehran',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operational_reminders_org_due
  ON operational_reminders(organization_id, deleted_at, status, due_at);

CREATE INDEX IF NOT EXISTS idx_operational_reminders_org_assignee
  ON operational_reminders(organization_id, assignee_id, deleted_at, due_at);

-- Reconcile the synthetic D1 staging principal with the real company owner UUID.
-- Password hashes, verifier values, email, and active session tokens are unchanged.
UPDATE profiles
SET id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948',
    full_name = 'محسن دربندی',
    phone = '09113828743',
    updated_at = datetime('now')
WHERE id = 'owner-cloudflare-staging'
  AND organization_id = 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd'
  AND NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
  );

UPDATE customs_admin_credentials
SET user_id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
WHERE user_id = 'owner-cloudflare-staging';

UPDATE customs_admin_sessions
SET user_id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
WHERE user_id = 'owner-cloudflare-staging';

UPDATE customs_os_auth_principals
SET user_id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
WHERE user_id = 'owner-cloudflare-staging';

UPDATE customs_os_auth_credentials
SET user_id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
WHERE user_id = 'owner-cloudflare-staging';

UPDATE customs_os_auth_sessions
SET user_id = '11ad257d-c3ba-49f4-b76a-c40a2cd0c948'
WHERE user_id = 'owner-cloudflare-staging';

-- Restore the second existing company profile used by chat memberships and reminders.
INSERT OR IGNORE INTO profiles
  (id, organization_id, email, full_name, role, is_active, created_at, updated_at, phone, client_id)
VALUES
  ('74a78e81-359c-4289-a35a-9d24ef1f3185',
   'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd',
   NULL, 'جعفر دربندی', 'broker', 1, datetime('now'), datetime('now'),
   '09113812434', NULL);
