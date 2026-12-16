-- Align seeded connection metadata with the owner's approved fixed Worker secrets.
-- No secret values are read, copied, or stored in D1.
-- This is additive; never edit migration 0024 after it has been applied.
UPDATE messenger_worker_connections
SET
  access_secret_name = CASE platform
    WHEN 'telegram' THEN 'TELEGRAM_BOT_TOKEN'
    WHEN 'bale' THEN 'BALE_BOT_TOKEN'
    ELSE access_secret_name
  END,
  webhook_secret_name = CASE platform
    WHEN 'telegram' THEN 'TELEGRAM_WEBHOOK_SECRET'
    WHEN 'bale' THEN 'BALE_WEBHOOK_SECRET'
    ELSE webhook_secret_name
  END,
  updated_at = datetime('now')
WHERE platform IN ('telegram', 'bale');
