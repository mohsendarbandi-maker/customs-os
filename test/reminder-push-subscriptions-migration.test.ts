import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.resolve(__dirname, '../migrations/cloudflare-d1/0031_d1_reminder_push_subscriptions.sql'),
  'utf8',
);
const upperMigration = migration.toUpperCase();

describe('D1 reminder push-subscription migration', () => {
  it('creates the canonical table and endpoint uniqueness required by the Worker API', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS push_subscriptions');
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_idx');
    for (const column of [
      'id', 'organization_id', 'user_id', 'endpoint', 'p256dh', 'auth',
      'user_agent', 'platform', 'created_at', 'last_seen_at', 'last_success_at',
      'failure_count', 'is_active',
    ]) expect(migration).toContain(column);
  });

  it('copies legacy rows with stable IDs and delivery metadata without overwriting canonical rows', () => {
    expect(migration).toContain('INSERT OR IGNORE INTO push_subscriptions');
    expect(migration).toContain('FROM legacy_push_subscriptions');
    expect(migration).toContain('last_success_at, failure_count, is_active');
    expect(upperMigration).not.toContain('DROP TABLE');
    expect(upperMigration).not.toContain('DELETE FROM');
    expect(upperMigration).not.toContain('UPDATE PUSH_SUBSCRIPTIONS');
  });

  it('retains the legacy source and does not impose a profile foreign key on historical orphan records', () => {
    expect(upperMigration).not.toContain('FOREIGN KEY');
    expect(upperMigration).toContain('INSERT INTO D1_MIGRATIONS');
  });
});
