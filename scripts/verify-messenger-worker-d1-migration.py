from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
legacy_sql = (ROOT / "migrations/cloudflare-d1/0023_create_legacy_tables.sql").read_text()
migration_sql = (ROOT / "migrations/cloudflare-d1/0025_messenger_worker_gateway.sql").read_text()
fixed_secret_sql = (ROOT / "migrations/cloudflare-d1/0026_messenger_fixed_worker_secrets.sql").read_text()
schedule_sql = (ROOT / "migrations/cloudflare-d1/0035_shipment_report_schedules.sql").read_text()

db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys = ON")
db.executescript(legacy_sql)

telegram_id = "3096b65e-071f-40a7-8ec8-ae06caacfd6a"
bale_id = "0cc465cc-1682-4dde-8585-4644f282c632"
org_id = "ad95fdf1-e0e2-439b-92b0-c20ab07cacdd"

db.execute(
    "INSERT INTO legacy_messenger_connections "
    "(id,organization_id,platform,external_account_id,display_name,secret_ref,webhook_secret_ref,"
    "verify_token_ref,app_secret_ref,config,enabled,created_by,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    (telegram_id, org_id, "telegram", "8589773074", "CustomsOsBot",
     "vault:telegram-access", "vault:telegram-webhook", None, None, "{}", 1,
     "owner-user", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"),
)
db.execute(
    "INSERT INTO legacy_messenger_connections "
    "(id,organization_id,platform,external_account_id,display_name,secret_ref,webhook_secret_ref,"
    "verify_token_ref,app_secret_ref,config,enabled,created_by,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    (bale_id, org_id, "bale", "1025890643", "Custom os",
     "vault:bale-access", "vault:bale-webhook", None, None, "{}", 1,
     "owner-user", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"),
)
db.execute(
    "INSERT INTO legacy_messenger_chats "
    "(id,organization_id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,"
    "enabled,created_at,conversation_id,client_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    ("chat-telegram-1", org_id, telegram_id, "-100123456789", "group", "inbox",
     "Operations group", None, 1, "2026-01-01T00:00:00.000Z", None, None),
)

db.execute(
    "INSERT INTO legacy_messenger_archive_topics "
    "(id,organization_id,connection_id,external_chat_id,topic_key,client_id,topic_id,topic_name,status,"
    "last_error_code,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    ("topic-1", org_id, telegram_id, "-100123456789", org_id, org_id, 16,
     "Archive topic", "ready", None, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"),
)
db.execute(
    "INSERT INTO legacy_messenger_report_runs "
    "(id,organization_id,messenger_chat_id,connection_id,report_date,status,attempt_count,"
    "external_message_id,report_snapshot,error_code,sent_at,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ("report-1", org_id, "chat-telegram-1", telegram_id, "2026-01-01", "sent", 1,
     "message-16", '{"report_date":"2026-01-01"}', None, "2026-01-02T00:00:00.000Z",
     "2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
)
db.execute(
    "INSERT INTO legacy_messenger_delivery_outbox "
    "(id,organization_id,connection_id,messenger_chat_id,chat_message_id,external_chat_id,status,"
    "attempt_count,external_message_id,last_error_code,next_attempt_at,sent_at,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ("outbox-1", org_id, telegram_id, "chat-telegram-1", "internal-message-1",
     "-100123456789", "queued", 0, None, None, "2026-01-02T00:00:00.000Z",
     None, "2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
)

db.executescript(migration_sql)
db.executescript(migration_sql)
db.executescript(fixed_secret_sql)
db.executescript(fixed_secret_sql)

connections = db.execute(
    "SELECT id,platform,access_secret_name,webhook_secret_name FROM messenger_worker_connections ORDER BY platform"
).fetchall()
assert len(connections) == 2, connections
assert connections[0][2] == "BALE_BOT_TOKEN", connections[0]
assert connections[0][3] == "BALE_WEBHOOK_SECRET", connections[0]
assert connections[1][2] == "TELEGRAM_BOT_TOKEN", connections[1]
assert connections[1][3] == "TELEGRAM_WEBHOOK_SECRET", connections[1]
assert all("vault:" not in value for row in connections for value in row), connections

chats = db.execute(
    "SELECT connection_id,external_chat_id,chat_type,purpose,enabled FROM messenger_worker_chats"
).fetchall()
assert chats == [(telegram_id, "-100123456789", "group", "inbox", 1)], chats
topics = db.execute(
    "SELECT connection_id,external_chat_id,topic_key,topic_id,status FROM messenger_worker_archive_topics"
).fetchall()
assert topics == [(telegram_id, "-100123456789", org_id, 16, "ready")], topics
reports = db.execute(
    "SELECT messenger_chat_id,report_date,status,external_message_id FROM messenger_worker_report_runs"
).fetchall()
assert reports == [("chat-telegram-1", "2026-01-01", "sent", "message-16")], reports
outbox = db.execute(
    "SELECT messenger_chat_id,chat_message_id,status FROM messenger_worker_delivery_outbox"
).fetchall()
assert outbox == [("chat-telegram-1", "internal-message-1", "queued")], outbox
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_connections").fetchone()[0] == 2
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_chats").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_report_runs").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_archive_topics").fetchone()[0] == 1

# New configurable shipment report schedules are additive and idempotent.
db.execute(
    "INSERT INTO messenger_worker_chats "
    "(id,organization_id,connection_id,external_chat_id,chat_type,purpose,display_name,enabled,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?)",
    ("chat-report-1", org_id, telegram_id, "-100987654321", "group", "daily_report",
     "Shipment reports", 1, "2026-01-03T00:00:00.000Z", "2026-01-03T00:00:00.000Z"),
)
db.executescript(schedule_sql)
db.executescript(schedule_sql)

db.execute(
    "INSERT INTO messenger_worker_shipment_report_schedules "
    "(id,organization_id,connection_id,messenger_chat_id,title,report_type,client_id,shipment_id,"
    "send_time,timezone,options_json,enabled,created_by,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ("schedule-1", org_id, telegram_id, "chat-report-1", "Today activity",
     "today_activity", None, None, "09:15", "Asia/Tehran",
     '{"includeChecklist":true,"phases":["customs","exit"]}', 1, "owner-user",
     "2026-01-03T00:00:00.000Z", "2026-01-03T00:00:00.000Z"),
)
schedule = db.execute(
    "SELECT connection_id,messenger_chat_id,report_type,send_time,timezone,enabled "
    "FROM messenger_worker_shipment_report_schedules WHERE id='schedule-1'"
).fetchone()
assert schedule == (telegram_id, "chat-report-1", "today_activity", "09:15", "Asia/Tehran", 1), schedule

db.execute(
    "INSERT INTO messenger_worker_shipment_report_schedule_runs "
    "(id,organization_id,schedule_id,report_date,status,attempt_count,external_message_ids,created_at,updated_at) "
    "VALUES (?,?,?,?,?,?,?,?,?)",
    ("schedule-run-1", org_id, "schedule-1", "2026-01-03", "sent", 1, '["message-17"]',
     "2026-01-03T09:15:00.000Z", "2026-01-03T09:15:00.000Z"),
)
run = db.execute(
    "SELECT status,attempt_count,external_message_ids FROM messenger_worker_shipment_report_schedule_runs "
    "WHERE schedule_id='schedule-1' AND report_date='2026-01-03'"
).fetchone()
assert run == ("sent", 1, '["message-17"]'), run

try:
    db.execute(
        "INSERT INTO messenger_worker_shipment_report_schedule_runs "
        "(id,organization_id,schedule_id,report_date,status,attempt_count,created_at,updated_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        ("schedule-run-duplicate", org_id, "schedule-1", "2026-01-03", "sending", 1,
         "2026-01-03T09:30:00.000Z", "2026-01-03T09:30:00.000Z"),
    )
    raise AssertionError("duplicate schedule/day run was accepted")
except sqlite3.IntegrityError:
    pass

for invalid in [
    ("bad-timezone", "UTC", "{}"),
    ("bad-options", "Asia/Tehran", "[]"),
]:
    try:
        db.execute(
            "INSERT INTO messenger_worker_shipment_report_schedules "
            "(id,organization_id,connection_id,messenger_chat_id,title,report_type,send_time,timezone,options_json,enabled,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (invalid[0], org_id, telegram_id, "chat-report-1", "Invalid", "today_activity",
             "09:15", invalid[1], invalid[2], 1, "2026-01-03T00:00:00.000Z", "2026-01-03T00:00:00.000Z"),
        )
        raise AssertionError(f"invalid schedule metadata was accepted: {invalid}")
    except sqlite3.IntegrityError:
        pass

assert db.execute("SELECT COUNT(*) FROM messenger_worker_shipment_report_schedule_runs").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM messenger_worker_report_runs").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM messenger_worker_messages").fetchone()[0] == 0
assert db.execute("PRAGMA foreign_key_check").fetchall() == []
print("Shipment report schedule migration 0035 passed: idempotent DDL, linked Telegram destinations, valid Tehran schedule options, and one delivery-run record per schedule/day; legacy messenger report history remains unchanged.")
print("Messenger D1 migrations 0024+0025 passed: connections, chats, archive topics, report history and outbox copied idempotently; fixed Worker secret names mapped; secret values excluded; legacy rows preserved.")
