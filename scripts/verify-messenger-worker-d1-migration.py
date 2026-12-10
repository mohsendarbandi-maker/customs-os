from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
legacy_sql = (ROOT / "migrations/cloudflare-d1/0023_create_legacy_tables.sql").read_text()
migration_sql = (ROOT / "migrations/cloudflare-d1/0024_messenger_worker_gateway.sql").read_text()
file_operations_sql = (ROOT / "migrations/cloudflare-d1/0025_messenger_worker_file_operations.sql").read_text()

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
db.executescript(file_operations_sql)
db.executescript(file_operations_sql)

db.execute(
    "INSERT OR IGNORE INTO messenger_worker_file_operations "
    "(id,organization_id,idempotency_key,operation,destination_connection_id,destination_chat_id,"
    "status,attempt_count,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    ("file-op-1", org_id, "upload-key-1", "upload", telegram_id, "-100123456789",
     "receipt_recorded", 1, "owner-user", "2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
)
db.execute(
    "INSERT OR IGNORE INTO messenger_worker_file_operations "
    "(id,organization_id,idempotency_key,operation,destination_connection_id,destination_chat_id,"
    "status,attempt_count,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    ("file-op-duplicate", org_id, "upload-key-1", "upload", telegram_id, "-100123456789",
     "receipt_recorded", 1, "owner-user", "2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z"),
)

connections = db.execute(
    "SELECT id,platform,access_secret_name,webhook_secret_name FROM messenger_worker_connections ORDER BY platform"
).fetchall()
assert len(connections) == 2, connections
assert connections[0][2] == "MESSENGER_BALE_ACCESS_" + bale_id.replace("-", "_").upper(), connections[0]
assert connections[0][3] == "MESSENGER_BALE_WEBHOOK_" + bale_id.replace("-", "_").upper(), connections[0]
assert connections[1][2] == "MESSENGER_TELEGRAM_ACCESS_" + telegram_id.replace("-", "_").upper(), connections[1]
assert connections[1][3] == "MESSENGER_TELEGRAM_WEBHOOK_" + telegram_id.replace("-", "_").upper(), connections[1]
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
file_ops = db.execute(
    "SELECT id,idempotency_key,operation,status FROM messenger_worker_file_operations"
).fetchall()
assert file_ops == [("file-op-1", "upload-key-1", "upload", "receipt_recorded")], file_ops
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_connections").fetchone()[0] == 2
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_chats").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_report_runs").fetchone()[0] == 1
assert db.execute("SELECT COUNT(*) FROM legacy_messenger_archive_topics").fetchone()[0] == 1

print("Messenger D1 migrations 0024-0025 passed: connections, chats, archive topics, report history and outbox copied idempotently; file-operation idempotency verified; secret values excluded; legacy rows preserved.")
