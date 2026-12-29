export interface ReminderDeliveryStatement {
  bind(...values: unknown[]): ReminderDeliveryStatement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface ReminderDeliveryDatabase {
  prepare(sql: string): ReminderDeliveryStatement;
}

export interface ClaimedReminderDelivery {
  reminder_id: string;
  user_id: string;
  fire_at: string;
  attempts: number;
  lease_token: string;
}

export interface ClaimReminderOptions {
  now: string;
  limit?: number;
  leaseSeconds?: number;
}

const MAX_ATTEMPTS = 4;
const MAX_BATCH = 100;
const MIN_LEASE_SECONDS = 30;
const MAX_LEASE_SECONDS = 900;

/**
 * Atomically claims due deliveries in one SQLite UPDATE ... RETURNING statement.
 * The lease columns are introduced by D1 migration 0033. This helper must remain
 * unreachable until that migration is applied to the target database.
 */
export async function claimReminderDeliveries(
  db: ReminderDeliveryDatabase,
  options: ClaimReminderOptions,
): Promise<ClaimedReminderDelivery[]> {
  const now = new Date(options.now);
  if (!Number.isFinite(now.getTime())) throw new Error('INVALID_CLAIM_TIME');
  const limit = Math.min(MAX_BATCH, Math.max(1, Math.trunc(options.limit ?? MAX_BATCH)));
  const leaseSeconds = Math.min(
    MAX_LEASE_SECONDS,
    Math.max(MIN_LEASE_SECONDS, Math.trunc(options.leaseSeconds ?? 180)),
  );
  const at = now.toISOString();

  const result = await db.prepare(`
    UPDATE reminder_deliveries
    SET lease_token = lower(hex(randomblob(16))),
        lease_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', ?, '+' || ? || ' seconds'),
        last_attempt_at = ?,
        updated_at = ?,
        attempts = attempts + 1
    WHERE rowid IN (
      SELECT d.rowid
      FROM reminder_deliveries d
      JOIN operational_reminders r
        ON r.id = d.reminder_id
      JOIN profiles p
        ON p.id = d.user_id
       AND p.organization_id = r.organization_id
       AND p.is_active = 1
       AND p.role <> 'client'
      JOIN notification_preferences np
        ON np.user_id = d.user_id
       AND np.push_enabled = 1
      WHERE d.status = 'pending'
        AND d.attempts < ?
        AND julianday(d.fire_at) <= julianday(?)
        AND (d.next_attempt_at IS NULL OR julianday(d.next_attempt_at) <= julianday(?))
        AND (d.lease_expires_at IS NULL OR julianday(d.lease_expires_at) <= julianday(?))
        AND r.status = 'open'
        AND r.deleted_at IS NULL
      ORDER BY d.fire_at ASC, d.reminder_id ASC, d.user_id ASC
      LIMIT ?
    )
    RETURNING reminder_id, user_id, fire_at, attempts, lease_token
  `).bind(at, leaseSeconds, at, at, MAX_ATTEMPTS, at, at, at, limit)
    .all<ClaimedReminderDelivery>();

  return result.results.filter(row =>
    typeof row.reminder_id === 'string' &&
    typeof row.user_id === 'string' &&
    typeof row.fire_at === 'string' &&
    typeof row.lease_token === 'string' &&
    Number.isInteger(Number(row.attempts)),
  );
}

export type ReminderDeliveryFinalStatus = 'sent' | 'failed' | 'skipped' | 'pending';

export interface FinishReminderDeliveryOptions {
  reminderId: string;
  userId: string;
  fireAt: string;
  leaseToken: string;
  status: ReminderDeliveryFinalStatus;
  now: string;
  error?: string | null;
  retryAt?: string | null;
}

/**
 * Finishes only the exact lease owner. A stale worker cannot overwrite a newer
 * claim after its lease expires and another worker reclaims the delivery.
 */
export async function finishReminderDelivery(
  db: ReminderDeliveryDatabase,
  options: FinishReminderDeliveryOptions,
): Promise<boolean> {
  if (!options.reminderId || !options.userId || !options.fireAt || !options.leaseToken) {
    throw new Error('INVALID_DELIVERY_LEASE');
  }
  const at = new Date(options.now);
  if (!Number.isFinite(at.getTime())) throw new Error('INVALID_FINISH_TIME');
  const error = typeof options.error === 'string' ? options.error.slice(0, 1000) : null;
  let retryAt: string | null = null;
  if (options.status === 'pending' && options.retryAt) {
    const parsedRetryAt = new Date(options.retryAt);
    if (!Number.isFinite(parsedRetryAt.getTime())) throw new Error('INVALID_RETRY_TIME');
    retryAt = parsedRetryAt.toISOString();
  }

  const result = await db.prepare(`
    UPDATE reminder_deliveries
    SET status = ?,
        sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END,
        error = ?,
        next_attempt_at = ?,
        lease_token = NULL,
        lease_expires_at = NULL,
        updated_at = ?
    WHERE reminder_id = ?
      AND user_id = ?
      AND fire_at = ?
      AND lease_token = ?
      AND julianday(lease_expires_at) > julianday(?)
      AND status = 'pending'
  `).bind(
    options.status,
    options.status,
    at.toISOString(),
    error,
    retryAt,
    at.toISOString(),
    options.reminderId,
    options.userId,
    options.fireAt,
    options.leaseToken,
    at.toISOString(),
  ).run();

  return Number(result.meta?.changes ?? 0) === 1;
}
