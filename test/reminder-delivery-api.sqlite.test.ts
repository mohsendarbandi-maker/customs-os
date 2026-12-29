import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  claimReminderDeliveries,
  finishReminderDelivery,
  type ReminderDeliveryDatabase,
  type ReminderDeliveryStatement,
} from '../worker/reminder-delivery-api';

type SqliteStatement = {
  all(...values: unknown[]): unknown[];
  run(...values: unknown[]): { changes: number | bigint };
};
type SqliteDatabase = {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
};
type SqliteConstructor = new (location: string) => SqliteDatabase;

class SqliteD1Adapter implements ReminderDeliveryDatabase {
  constructor(private readonly sqlite: SqliteDatabase) {}
  prepare(sql: string): ReminderDeliveryStatement {
    const statement = this.sqlite.prepare(sql);
    let values: unknown[] = [];
    return {
      bind(...next: unknown[]) { values = next; return this; },
      async all<T>() { return { results: statement.all(...values) as T[] }; },
      async run() { return { meta: { changes: Number(statement.run(...values).changes) } }; },
    };
  }
}

describe('D1 reminder lease SQL against real SQLite', () => {
  let db: SqliteDatabase | undefined;
  afterEach(() => { db?.close(); db = undefined; });

  it('claims once, reclaims an expired lease, rejects stale completion and accepts the current owner', async () => {
    // Node 22.5+ ships the same SQLite engine family used by D1. Dynamic import
    // keeps the project type surface compatible with its pinned @types/node.
    const require = createRequire(import.meta.url);
    const sqlite = require('node:sqlite') as { DatabaseSync: SqliteConstructor };
    db = new sqlite.DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE operational_reminders (
        id TEXT PRIMARY KEY, organization_id TEXT NOT NULL,
        status TEXT NOT NULL, deleted_at TEXT
      );
      CREATE TABLE profiles (
        id TEXT PRIMARY KEY, organization_id TEXT NOT NULL,
        role TEXT NOT NULL, is_active INTEGER NOT NULL
      );
      CREATE TABLE notification_preferences (
        user_id TEXT PRIMARY KEY, push_enabled INTEGER NOT NULL
      );
      CREATE TABLE reminder_deliveries (
        reminder_id TEXT NOT NULL, user_id TEXT NOT NULL, fire_at TEXT NOT NULL,
        status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        sent_at TEXT, error TEXT, created_at TEXT NOT NULL,
        PRIMARY KEY (reminder_id, user_id, fire_at)
      );
      INSERT INTO operational_reminders(id, organization_id, status)
        VALUES ('r1', 'org1', 'open');
      INSERT INTO profiles(id, organization_id, role, is_active)
        VALUES ('u1', 'org1', 'admin', 1);
      INSERT INTO notification_preferences(user_id, push_enabled)
        VALUES ('u1', 1);
      INSERT INTO reminder_deliveries(reminder_id, user_id, fire_at, status, created_at)
        VALUES ('r1', 'u1', '2026-12-29T08:00:00.000Z', 'pending', '2026-12-29T07:00:00.000Z');
    `);
    const migration = fs.readFileSync(
      path.resolve(process.cwd(), 'migrations/cloudflare-d1/0033_reminder_delivery_leases.sql'),
      'utf8',
    );
    db.exec(migration);

    const d1 = new SqliteD1Adapter(db);
    const first = await claimReminderDeliveries(d1, {
      now: '2026-12-29T08:00:00.000Z', limit: 1, leaseSeconds: 30,
    });
    expect(first).toHaveLength(1);
    expect(first[0].attempts).toBe(1);

    const expiredAt = '2026-12-29T08:00:31.000Z';
    expect(await finishReminderDelivery(d1, {
      reminderId: 'r1', userId: 'u1', fireAt: '2026-12-29T08:00:00.000Z',
      leaseToken: first[0].lease_token, status: 'sent', now: expiredAt,
    })).toBe(false);

    const second = await claimReminderDeliveries(d1, {
      now: expiredAt, limit: 1, leaseSeconds: 30,
    });
    expect(second).toHaveLength(1);
    expect(second[0].attempts).toBe(2);
    expect(second[0].lease_token).not.toBe(first[0].lease_token);

    expect(await finishReminderDelivery(d1, {
      reminderId: 'r1', userId: 'u1', fireAt: '2026-12-29T08:00:00.000Z',
      leaseToken: first[0].lease_token, status: 'sent', now: expiredAt,
    })).toBe(false);
    expect(await finishReminderDelivery(d1, {
      reminderId: 'r1', userId: 'u1', fireAt: '2026-12-29T08:00:00.000Z',
      leaseToken: second[0].lease_token, status: 'sent', now: expiredAt,
    })).toBe(true);

    const rows = db.prepare(
      'SELECT status, attempts, lease_token, lease_expires_at FROM reminder_deliveries WHERE reminder_id = ?',
    ).all('r1') as Array<{ status: string; attempts: number; lease_token: string | null; lease_expires_at: string | null }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'sent', attempts: 2, lease_token: null, lease_expires_at: null });
  });
});
