-- D1-native reminder push subscriptions.
-- Preserve every legacy device row and its stable ID. The legacy table remains
-- untouched for rollback/forensics; no profile FK is added because historical
-- records include orphaned user IDs that must not be discarded by migration.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  platform TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_success_at TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_idx
  ON push_subscriptions(endpoint);

CREATE INDEX IF NOT EXISTS push_subscriptions_org_user_active_idx
  ON push_subscriptions(organization_id, user_id, is_active, last_seen_at);

-- INSERT OR IGNORE makes the copy replay-safe without updating or replacing
-- any existing canonical row. The source table is deliberately retained.
INSERT OR IGNORE INTO push_subscriptions (
  id, organization_id, user_id, endpoint, p256dh, auth, user_agent,
  platform, created_at, last_seen_at, last_success_at, failure_count, is_active
)
SELECT
  id, organization_id, user_id, endpoint, p256dh, auth, user_agent,
  platform, created_at, last_seen_at, last_success_at, failure_count, is_active
FROM legacy_push_subscriptions;

INSERT INTO d1_migrations (name)
SELECT '0031_d1_reminder_push_subscriptions.sql'
WHERE NOT EXISTS (
  SELECT 1 FROM d1_migrations WHERE name = '0031_d1_reminder_push_subscriptions.sql'
);
