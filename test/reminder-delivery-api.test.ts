import { describe, expect, it } from 'vitest';
import {
  claimReminderDeliveries,
  finishReminderDelivery,
  type ReminderDeliveryDatabase,
  type ReminderDeliveryStatement,
} from '../worker/reminder-delivery-api';

class Statement implements ReminderDeliveryStatement {
  values: unknown[] = [];
  constructor(
    private readonly db: FakeDatabase,
    readonly sql: string,
  ) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async all<T>() {
    this.db.calls.push({ sql: this.sql, values: this.values });
    return { results: this.db.claimed as T[] };
  }
  async run() {
    this.db.calls.push({ sql: this.sql, values: this.values });
    return { meta: { changes: this.db.changes } };
  }
}

class FakeDatabase implements ReminderDeliveryDatabase {
  calls: Array<{ sql: string; values: unknown[] }> = [];
  claimed: Array<Record<string, unknown>> = [];
  changes = 1;
  prepare(sql: string) { return new Statement(this, sql); }
}

describe('D1 reminder delivery claim and lease engine', () => {
  it('claims with one atomic update-returning statement and enforces tenant, role and push eligibility', async () => {
    const db = new FakeDatabase();
    db.claimed = [{
      reminder_id: 'reminder-1',
      user_id: 'user-1',
      fire_at: '2026-12-29T07:00:00.000Z',
      attempts: 1,
      lease_token: 'a'.repeat(32),
    }];

    const rows = await claimReminderDeliveries(db, {
      now: '2026-12-29T08:00:00.000Z',
      limit: 500,
      leaseSeconds: 30,
    });

    expect(rows).toHaveLength(1);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toContain('UPDATE reminder_deliveries');
    expect(db.calls[0].sql).toContain('RETURNING reminder_id, user_id, fire_at, attempts, lease_token');
    expect(db.calls[0].sql).toContain('p.organization_id = r.organization_id');
    expect(db.calls[0].sql).toContain("p.role <> 'client'");
    expect(db.calls[0].sql).toContain('np.push_enabled = 1');
    expect(db.calls[0].sql).toContain('d.lease_expires_at IS NULL OR d.lease_expires_at <= ?');
    expect(db.calls[0].values).toEqual([
      '2026-12-29T08:00:00.000Z',
      30,
      '2026-12-29T08:00:00.000Z',
      '2026-12-29T08:00:00.000Z',
      4,
      '2026-12-29T08:00:00.000Z',
      '2026-12-29T08:00:00.000Z',
      '2026-12-29T08:00:00.000Z',
      100,
    ]);
  });

  it('rejects invalid claim time before touching D1', async () => {
    const db = new FakeDatabase();
    await expect(claimReminderDeliveries(db, { now: 'not-a-date' })).rejects.toThrow('INVALID_CLAIM_TIME');
    expect(db.calls).toHaveLength(0);
  });

  it('finishes only the lease owner and refuses stale lease tokens', async () => {
    const db = new FakeDatabase();
    db.changes = 0;
    const finished = await finishReminderDelivery(db, {
      reminderId: 'reminder-1',
      userId: 'user-1',
      fireAt: '2026-12-29T07:00:00.000Z',
      leaseToken: 'stale-token',
      status: 'sent',
      now: '2026-12-29T08:00:00.000Z',
    });

    expect(finished).toBe(false);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toContain('lease_token = ?');
    expect(db.calls[0].sql).toContain('julianday(d.lease_expires_at) > julianday(?)');
    expect(db.calls[0].sql).toContain("status = 'pending'");
    expect(db.calls[0].values).toContain('stale-token');
  });

  it('schedules retry and clears the claimed lease on a pending result', async () => {
    const db = new FakeDatabase();
    const finished = await finishReminderDelivery(db, {
      reminderId: 'reminder-1',
      userId: 'user-1',
      fireAt: '2026-12-29T07:00:00.000Z',
      leaseToken: 'lease-token',
      status: 'pending',
      error: 'temporary provider failure',
      retryAt: '2026-12-29T08:05:00.000Z',
      now: '2026-12-29T08:00:00.000Z',
    });

    expect(finished).toBe(true);
    expect(db.calls[0].sql).toContain('next_attempt_at = ?');
    expect(db.calls[0].sql).toContain('lease_token = NULL');
    expect(db.calls[0].values).toContain('2026-12-29T08:05:00.000Z');
  });

  it('rejects invalid retry timestamps before issuing a finish update', async () => {
    const db = new FakeDatabase();
    await expect(finishReminderDelivery(db, {
      reminderId: 'reminder-1',
      userId: 'user-1',
      fireAt: '2026-12-29T07:00:00.000Z',
      leaseToken: 'lease-token',
      status: 'pending',
      retryAt: 'not-a-date',
      now: '2026-12-29T08:00:00.000Z',
    })).rejects.toThrow('INVALID_RETRY_TIME');
    expect(db.calls).toHaveLength(0);
  });

  it('clamps claim batch and lease duration to bounded limits', async () => {
    const db = new FakeDatabase();
    await claimReminderDeliveries(db, {
      now: '2026-12-29T08:00:00.000Z',
      limit: 10000,
      leaseSeconds: 3600,
    });
    expect(db.calls[0].values[1]).toBe(900);
    expect(db.calls[0].values[8]).toBe(100);
  });
});
