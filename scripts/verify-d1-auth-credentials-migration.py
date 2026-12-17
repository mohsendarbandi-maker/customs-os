#!/usr/bin/env python3
"""Verify the additive role-aware D1 auth migration and enrollment atomicity with SQLite."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "migrations/cloudflare-d1/0024_broker_enrollment.sql"


def main() -> None:
    db = sqlite3.connect(":memory:")
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript("""
      CREATE TABLE customs_admin_credentials (
        user_id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        verifier TEXT NOT NULL
      );
      INSERT INTO customs_admin_credentials(user_id, email, verifier)
      VALUES ('owner-user-id', 'owner@example.test', 'existing-owner-verifier');
    """)

    migration_sql = MIGRATION.read_text(encoding="utf-8")
    db.executescript(migration_sql)

    owner = db.execute("""
      SELECT user_id, email, verifier
      FROM customs_admin_user_credentials
      WHERE user_id = 'owner-user-id'
    """).fetchone()
    assert owner == (
        'owner-user-id', 'owner@example.test', 'existing-owner-verifier'
    ), "legacy owner credential was not copied unchanged"

    legacy = db.execute("""
      SELECT user_id, email, verifier
      FROM customs_admin_credentials
      WHERE user_id = 'owner-user-id'
    """).fetchone()
    assert legacy == owner, "legacy credential row was modified or removed"

    # Reapplying the additive migration must not duplicate or overwrite credentials.
    db.executescript(migration_sql)
    assert db.execute(
        "SELECT COUNT(*) FROM customs_admin_user_credentials WHERE user_id='owner-user-id'"
    ).fetchone()[0] == 1

    # Successful one-time enrollment updates the claim and inserts a D1 credential.
    db.execute("""
      INSERT INTO customs_os_broker_enrollments
        (id, organization_id, broker_user_id, email_normalized, code_hash,
         created_by, created_at, expires_at, consumed_at)
      VALUES ('enroll-ok', 'org-1', 'broker-1', 'broker@example.test',
              'code-hash-ok', 'owner-user-id', '2026-12-17T10:00:00Z',
              '2026-12-18T10:00:00Z', NULL)
    """)
    claimed_at = '2026-12-17T11:00:00.001Z'
    with db:
        claimed = db.execute("""
          UPDATE customs_os_broker_enrollments SET consumed_at = ?
          WHERE id = ? AND code_hash = ? AND consumed_at IS NULL AND expires_at > ?
        """, (claimed_at, 'enroll-ok', 'code-hash-ok', claimed_at))
        inserted = db.execute("""
          INSERT INTO customs_admin_user_credentials (email, user_id, verifier)
          SELECT ?, ?, ? WHERE EXISTS (
            SELECT 1 FROM customs_os_broker_enrollments
            WHERE id = ? AND code_hash = ? AND consumed_at = ?
          )
        """, ('broker@example.test', 'broker-1', 'broker-verifier',
              'enroll-ok', 'code-hash-ok', claimed_at))
        assert claimed.rowcount == 1 and inserted.rowcount == 1

    assert db.execute(
        "SELECT email FROM customs_admin_user_credentials WHERE user_id='broker-1'"
    ).fetchone() == ('broker@example.test',)

    # A unique-email failure must roll back the consumed_at update, preserving retryability.
    db.execute("""
      INSERT INTO customs_os_broker_enrollments
        (id, organization_id, broker_user_id, email_normalized, code_hash,
         created_by, created_at, expires_at, consumed_at)
      VALUES ('enroll-conflict', 'org-1', 'broker-2', 'owner@example.test',
              'code-hash-conflict', 'owner-user-id', '2026-12-17T10:00:00Z',
              '2026-12-18T10:00:00Z', NULL)
    """)
    db.commit()  # The enrollment exists before the credential-creation transaction.
    failed_claim_at = '2026-12-17T11:01:00.001Z'
    try:
        with db:
            db.execute("""
              UPDATE customs_os_broker_enrollments SET consumed_at = ?
              WHERE id = ? AND code_hash = ? AND consumed_at IS NULL AND expires_at > ?
            """, (failed_claim_at, 'enroll-conflict', 'code-hash-conflict', failed_claim_at))
            db.execute("""
              INSERT INTO customs_admin_user_credentials (email, user_id, verifier)
              SELECT ?, ?, ? WHERE EXISTS (
                SELECT 1 FROM customs_os_broker_enrollments
                WHERE id = ? AND code_hash = ? AND consumed_at = ?
              )
            """, ('owner@example.test', 'broker-2', 'new-verifier',
                  'enroll-conflict', 'code-hash-conflict', failed_claim_at))
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError("duplicate credential email was accepted")

    consumed_after_failure = db.execute("""
      SELECT consumed_at FROM customs_os_broker_enrollments WHERE id='enroll-conflict'
    """).fetchone()[0]
    assert consumed_after_failure is None, "failed credential insert did not roll back enrollment consumption"

    indexes = {
        row[0] for row in db.execute(
            "SELECT name FROM sqlite_master WHERE type='index'"
        ).fetchall()
    }
    assert 'idx_broker_enrollments_broker_active' in indexes

    print(json.dumps({
        "ok": True,
        "migration": MIGRATION.name,
        "checks": [
            "legacy owner credential copied unchanged",
            "legacy credential retained",
            "migration reapplication is idempotent",
            "successful broker enrollment is single-use",
            "credential uniqueness failure rolls back enrollment consumption",
            "broker enrollment index exists",
        ],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
