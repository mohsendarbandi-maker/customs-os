import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.resolve(__dirname, '../migrations/cloudflare-d1/0033_reminder_delivery_leases.sql'),
  'utf8',
);
const normalized = migration.toUpperCase();

describe('D1 reminder delivery lease migration', () => {
  it('adds only nullable lease and retry metadata to the existing delivery ledger', () => {
    for (const column of [
      'lease_token TEXT',
      'lease_expires_at TEXT',
      'next_attempt_at TEXT',
      'last_attempt_at TEXT',
      'updated_at TEXT',
    ]) expect(migration).toContain(column);
    expect(normalized.match(/ALTER TABLE REMINDER_DELIVERIES ADD COLUMN/g)).toHaveLength(5);
  });

  it('adds a claim lookup index without changing existing delivery rows', () => {
    expect(migration).toContain('CREATE INDEX idx_reminder_deliveries_claim');
    expect(migration).toContain('status, next_attempt_at, lease_expires_at, fire_at');
    expect(normalized).not.toContain('DROP TABLE');
    expect(normalized).not.toContain('DROP COLUMN');
    expect(normalized).not.toContain('DELETE FROM');
    expect(normalized).not.toContain('UPDATE REMINDER_DELIVERIES');
    expect(normalized).not.toContain('INSERT INTO REMINDER_DELIVERIES');
  });

  it('keeps the migration additive and does not activate a sender or schedule', () => {
    expect(normalized).not.toContain('CRON');
    expect(normalized).not.toContain('CREATE TRIGGER');
    expect(normalized).not.toContain('CREATE TABLE');
  });
});
