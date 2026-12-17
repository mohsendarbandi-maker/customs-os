import { describe, expect, it } from 'vitest';
import { handleMessengerWebhook, type MessengerEnv } from './messenger-gateway-api';

class FakeStatement {
  values: unknown[] = [];
  constructor(private sql: string, private db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() {
    if (this.sql.includes('FROM messenger_channels')) return this.db.channel as T;
    if (this.sql.includes('FROM messenger_chat_routes')) return this.db.route as T;
    return null;
  }
  async run() {
    this.db.writes.push({ sql: this.sql, values: this.values });
    return { success: true, meta: { changes: this.sql.includes('INSERT OR IGNORE INTO messenger_inbox') ? (this.db.duplicate ? 0 : 1) : 1 } };
  }
}
class FakeD1 {
  channel: unknown = { organization_id: 'org-a', enabled: 1 };
  route: unknown = null;
  duplicate = false;
  writes: Array<{ sql: string; values: unknown[] }> = [];
  prepare(sql: string) { return new FakeStatement(sql, this); }
}
const secret = 'test-secret-token';
const env = (db: FakeD1, overrides: Partial<MessengerEnv> = {}) => ({
  CUSTOMS_AUTH_DB: db as never, MESSENGER_PORT_ENABLED: 'true',
  TELEGRAM_BOT_TOKEN: 'bot-token', BALE_BOT_TOKEN: 'bale-token',
  TELEGRAM_WEBHOOK_SECRET: secret, BALE_WEBHOOK_SECRET: 'bale-secret-0123456789',
  MESSENGER_TELEGRAM_ENABLED: 'true', MESSENGER_BALE_ENABLED: 'true',
  ...overrides,
}) as MessengerEnv;
const update = { update_id: 123, message: { message_id: 9, chat: { id: 1001, type: 'private' }, from: { id: 7, first_name: 'Test' }, text: 'Hello' } };
describe('D1 messenger gateway webhook', () => {
  it('is disabled unless the explicit feature flag is true', async () => {
    const db = new FakeD1();
    const response = await handleMessengerWebhook(new Request('https://app.test/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001', { method: 'POST' }), env(db, { MESSENGER_PORT_ENABLED: 'false' }), new URL('https://app.test/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001'));
    expect(response.status).toBe(404);
    expect(db.writes).toHaveLength(0);
  });
  it('rejects invalid Telegram webhook secrets before writing', async () => {
    const db = new FakeD1();
    const path = '/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' }, body: JSON.stringify(update) }), env(db), new URL('https://app.test' + path));
    expect(response.status).toBe(401);
    expect(db.writes).toHaveLength(0);
  });
  it('stores Telegram inbox messages and file metadata idempotently', async () => {
    const db = new FakeD1();
    const path = '/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify({ ...update, message: { ...update.message, document: { file_id: 'file-1', file_unique_id: 'unique-1', file_name: 'invoice.pdf', mime_type: 'application/pdf', file_size: 10 } } }) }), env(db), new URL('https://app.test' + path));
    expect(response.status).toBe(200);
    expect(db.writes.some(x => x.sql.includes('INSERT OR IGNORE INTO messenger_inbox'))).toBe(true);
    expect(db.writes.some(x => x.sql.includes('INSERT INTO messenger_chat_routes'))).toBe(true);
    expect(db.writes.some(x => x.sql.includes('INSERT OR IGNORE INTO messenger_file_archive'))).toBe(true);
  });
  it('retries file archive completion after an inbox event was already recorded', async () => {
    const db = new FakeD1();
    db.duplicate = true;
    const path = '/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify({ ...update, message: { ...update.message, document: { file_id: 'file-retry', file_name: 'retry.pdf', mime_type: 'application/pdf', file_size: 10 } } }),
    }), env(db), new URL('https://app.test' + path));
    expect(response.status).toBe(200);
    expect(db.writes.some(x => x.sql.includes('INSERT OR IGNORE INTO messenger_file_archive'))).toBe(true);
  });
  it('bridges inbound Telegram text to its mapped D1 internal conversation', async () => {
    const db = new FakeD1();
    db.route = { conversation_id: 'conversation-1', enabled: 1 };
    const path = '/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(update),
    }), env(db), new URL('https://app.test' + path));
    expect(response.status).toBe(200);
    expect(db.writes.some(x => x.sql.includes('INSERT OR IGNORE INTO chat_v2_messages'))).toBe(true);
    expect(db.writes.some(x => x.sql.includes('UPDATE chat_v2_conversations SET updated_at'))).toBe(true);
  });
  it('keeps Telegram live while Bale is deliberately held back', async () => {
    const db = new FakeD1();
    const path = '/webhooks/messenger/telegram/00000000-0000-4000-8000-000000000001';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(update),
    }), env(db, { MESSENGER_BALE_ENABLED: 'false' }), new URL('https://app.test' + path));
    expect(response.status).toBe(200);
  });
  it('rejects Bale D1 webhooks while the Bale platform flag is off', async () => {
    const db = new FakeD1();
    const path = '/webhooks/messenger/bale/00000000-0000-4000-8000-000000000002/bale-secret-0123456789';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, {
      method: 'POST',
      body: JSON.stringify({ update_id: 44, message: update.message }),
    }), env(db, { MESSENGER_BALE_ENABLED: 'false' }), new URL('https://app.test' + path));
    expect(response.status).toBe(404);
    expect(db.writes).toHaveLength(0);
  });
  it('authenticates Bale webhooks using the existing secret-path convention', async () => {
    const db = new FakeD1();
    const path = '/webhooks/messenger/bale/00000000-0000-4000-8000-000000000002/bale-secret-0123456789';
    const response = await handleMessengerWebhook(new Request('https://app.test' + path, { method: 'POST', body: JSON.stringify({ update_id: 44, message: update.message }) }), env(db), new URL('https://app.test' + path));
    expect(response.status).toBe(200);
  });
});
