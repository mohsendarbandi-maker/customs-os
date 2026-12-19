-- 0023: add the active D1 Push subscription store without removing the
-- imported legacy snapshot. Preserve subscription IDs, endpoint ownership,
-- keys, platform metadata and delivery health fields.
CREATE TABLE IF NOT EXISTS legacy_push_subscriptions (
  id TEXT PRIMARY KEY,
  organization_id TEXT,
  user_id TEXT,
  endpoint TEXT,
  p256dh TEXT,
  auth TEXT,
  user_agent TEXT,
  platform TEXT,
  created_at TEXT,
  last_seen_at TEXT,
  last_success_at TEXT,
  failure_count INTEGER,
  is_active INTEGER
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  platform TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  last_success_at TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions_endpoint
  ON push_subscriptions(endpoint);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_org_user_active
  ON push_subscriptions(organization_id,user_id,is_active,last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_created
  ON push_subscriptions(user_id,created_at DESC);

-- Keep the source snapshot intact for rollback and count reconciliation.
-- Re-running the migration is idempotent and keeps the original row IDs.
INSERT OR IGNORE INTO push_subscriptions(
  id,organization_id,user_id,endpoint,p256dh,auth,user_agent,platform,
  created_at,last_seen_at,last_success_at,failure_count,is_active
)
SELECT
  id,organization_id,user_id,endpoint,p256dh,auth,user_agent,platform,
  created_at,last_seen_at,last_success_at,COALESCE(failure_count,0),COALESCE(is_active,1)
FROM legacy_push_subscriptions
WHERE id IS NOT NULL
  AND organization_id IS NOT NULL
  AND user_id IS NOT NULL
  AND endpoint IS NOT NULL
  AND p256dh IS NOT NULL
  AND auth IS NOT NULL
  AND created_at IS NOT NULL;
