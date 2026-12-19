from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "supabase/migrations-cloudflare/0023_reminder_push_subscriptions.sql"
sql = MIGRATION.read_text()

# Simulate a Production/Staging database that already contains the immutable
# legacy snapshot and verify exact ID + metadata preservation.
db = sqlite3.connect(":memory:")
legacy_schema = """
CREATE TABLE legacy_push_subscriptions (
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
"""
db.executescript(legacy_schema)
rows = [
    (
        "device-owner-1", "org-1", "user-1",
        "https://fcm.googleapis.com/fcm/send/device-owner-1",
        "p256dh-owner-1", "auth-owner-1", "Chrome desktop", "desktop",
        "2026-12-01T10:00:00.000Z", "2026-12-19T10:00:00.000Z",
        "2026-12-19T09:00:00.000Z", 2, 1,
    ),
    (
        "device-owner-2", "org-1", "user-1",
        "https://web.push.apple.com/device-owner-2",
        "p256dh-owner-2", "auth-owner-2", "iPhone Safari", "ios",
        "2026-12-02T10:00:00.000Z", "2026-12-19T11:00:00.000Z",
        None, 0, 1,
    ),
    (
        "device-broker-1", "org-1", "user-2",
        "https://updates.push.services.mozilla.com/wpush/v2/device-broker-1",
        "p256dh-broker-1", "auth-broker-1", "Firefox Android", "android",
        "2026-12-03T10:00:00.000Z", "2026-12-18T10:00:00.000Z",
        None, 4, 0,
    ),
]
db.executemany(
    "INSERT INTO legacy_push_subscriptions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    rows,
)
db.commit()

db.executescript(sql)
db.executescript(sql)  # Migration must be safely repeatable.

expected_rows = sorted(rows, key=lambda row: row[0])
legacy_after = db.execute(
    "SELECT * FROM legacy_push_subscriptions ORDER BY id"
).fetchall()
active_after = db.execute(
    "SELECT id,organization_id,user_id,endpoint,p256dh,auth,user_agent,platform,"
    "created_at,last_seen_at,last_success_at,failure_count,is_active "
    "FROM push_subscriptions ORDER BY id"
).fetchall()
assert legacy_after == expected_rows, (legacy_after, expected_rows)
assert active_after == expected_rows, (active_after, expected_rows)
assert db.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 3

indexes = db.execute("PRAGMA index_list(push_subscriptions)").fetchall()
unique_endpoint = [
    index for index in indexes
    if index[1] == "uq_push_subscriptions_endpoint" and index[2] == 1
]
assert unique_endpoint, indexes

try:
    db.execute(
        "INSERT INTO push_subscriptions "
        "(id,organization_id,user_id,endpoint,p256dh,auth,created_at) "
        "VALUES (?,?,?,?,?,?,?)",
        ("duplicate", "org-1", "user-3", rows[0][3], "p256dh-x", "auth-x", rows[0][8]),
    )
    raise AssertionError("duplicate endpoint was accepted")
except sqlite3.IntegrityError:
    pass

# A fresh Staging database may not yet have the legacy snapshot table.
empty = sqlite3.connect(":memory:")
empty.executescript(sql)
assert empty.execute("SELECT COUNT(*) FROM legacy_push_subscriptions").fetchone()[0] == 0
assert empty.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 0
empty.executescript(sql)
assert empty.execute("SELECT COUNT(*) FROM push_subscriptions").fetchone()[0] == 0

print(
    "Reminder Push D1 migration 0023 passed: legacy IDs and all device metadata "
    "preserved, active rows copied idempotently, endpoint uniqueness enforced, "
    "legacy snapshot unchanged, and empty Staging bootstrap supported."
)
