import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  handleMessengerWorkerWebhook,
  processMessengerWorkerScheduled,
  resolveMessengerSecret,
} from '../worker/messenger-worker-gateway';

const root = process.cwd();
const connectionId = '3096b65e-071f-40a7-8ec8-ae06caacfd6a';
const accessName = 'TELEGRAM_BOT_TOKEN';
const webhookName = 'TELEGRAM_WEBHOOK_SECRET';

describe('Messenger Worker secret bindings', () => {
  it('resolves only the approved fixed platform bindings', () => {
    const env = {
      TELEGRAM_BOT_TOKEN: 'telegram-fixed-token',
      TELEGRAM_WEBHOOK_SECRET: 'telegram-fixed-webhook',
      BALE_BOT_TOKEN: 'bale-fixed-token',
      BALE_WEBHOOK_SECRET: 'bale-fixed-webhook',
      VAPID_PUBLIC_KEY: 'reserved-vapid-public',
      VAPID_PRIVATE_KEY: 'reserved-vapid-private',
      VAPID_SUBJECT: 'mailto:admin@example.invalid',
      ['MESSENGER_TELEGRAM_ACCESS_' + connectionId.replace(/-/g, '_').toUpperCase()]: 'must-not-be-used',
    };
    expect(resolveMessengerSecret(env, 'telegram', 'access')).toBe('telegram-fixed-token');
    expect(resolveMessengerSecret(env, 'telegram', 'webhook')).toBe('telegram-fixed-webhook');
    expect(resolveMessengerSecret(env, 'bale', 'access')).toBe('bale-fixed-token');
    expect(resolveMessengerSecret(env, 'bale', 'webhook')).toBe('bale-fixed-webhook');
  });

  it('does not resolve credentials from per-connection dynamic bindings or Vault references', () => {
    const suffix = connectionId.replace(/-/g, '_').toUpperCase();
    const env = {
      ['MESSENGER_TELEGRAM_ACCESS_' + suffix]: 'must-not-be-used',
      ['MESSENGER_TELEGRAM_WEBHOOK_' + suffix]: 'must-not-be-used',
      'vault:0abf15be-7aef-4cd0-ba15-93afe32eed97': 'must-not-be-used',
    };
    expect(resolveMessengerSecret(env, 'telegram', 'access')).toBeNull();
    expect(resolveMessengerSecret(env, 'telegram', 'webhook')).toBeNull();
  });
});

describe('D1 Telegram/Bale webhook inbox', () => {
  function fakeDatabase(changes = 1, chatMapping: { id: string; conversation_id: string | null; enabled: number } | null = null) {
    const writes: Array<{ sql: string; values: unknown[] }> = [];
    const connection = {
      id: connectionId,
      organization_id: 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd',
      platform: 'telegram' as const,
      external_account_id: '8589773074',
      display_name: 'CustomsOsBot',
      access_secret_name: accessName,
      webhook_secret_name: webhookName,
      config_json: '{}',
      enabled: 1,
    };
    const db = {
      prepare(sql: string) {
        let values: unknown[] = [];
        return {
          bind(...args: unknown[]) { values = args; return this; },
          async first() {
            if (sql.includes('FROM messenger_worker_connections')) return connection;
            if (sql.includes('FROM messenger_worker_chats')) return chatMapping;
            if (sql.includes('FROM chat_v2_conversations') && chatMapping?.conversation_id) return { id: chatMapping.conversation_id };
            return null;
          },
          async all() { return { results: [] }; },
          async run() {
            writes.push({ sql, values });
            if (sql.includes('INSERT OR IGNORE INTO messenger_worker_events')) return { meta: { changes } };
            return { meta: { changes: 1 } };
          },
        };
      },
    };
    return { db, writes };
  }

  it('accepts the existing Telegram webhook URL and stores inbound text in the D1 inbox', async () => {
    const { db, writes } = fakeDatabase();
    const request = new Request('https://darbandicommercial.ir/webhooks/messenger/telegram/' + connectionId, {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'telegram-hook-secret', 'content-type': 'application/json' },
      body: JSON.stringify({
        update_id: 90210,
        message: {
          message_id: 41,
          text: 'پیام آزمایشی',
          chat: { id: -100123456789, type: 'supergroup', title: 'گروه آزمایشی' },
          from: { id: 7001, first_name: 'Test Sender' },
        },
      }),
    });
    const response = await handleMessengerWorkerWebhook(
      request,
      db as Parameters<typeof handleMessengerWorkerWebhook>[1],
      new URL(request.url),
      { [webhookName]: 'telegram-hook-secret' },
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({ ok: true, accepted: true });
    expect(writes.some((write) => write.sql.includes('INSERT OR IGNORE INTO messenger_worker_events'))).toBe(true);
    expect(writes.some((write) => write.sql.includes('INSERT OR IGNORE INTO messenger_worker_chats'))).toBe(true);
    const message = writes.find((write) => write.sql.includes('INSERT OR IGNORE INTO messenger_worker_messages'));
    expect(message?.values).toContain('پیام آزمایشی');
    expect(message?.values).toContain('7001');
  });

  it('rejects invalid Telegram webhook secrets before recording the event', async () => {
    const { db, writes } = fakeDatabase();
    const request = new Request('https://darbandicommercial.ir/webhooks/messenger/telegram/' + connectionId, {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ update_id: 90211, message: { message_id: 42, text: 'blocked', chat: { id: 123 } } }),
    });
    const response = await handleMessengerWorkerWebhook(
      request,
      db,
      new URL(request.url),
      { [webhookName]: 'telegram-hook-secret' },
    );
    expect(response?.status).toBe(403);
    expect(writes).toHaveLength(0);
  });

  it('deduplicates replayed provider updates without inserting a second inbox message', async () => {
    const { db, writes } = fakeDatabase(0);
    const request = new Request('https://darbandicommercial.ir/webhooks/messenger/telegram/' + connectionId, {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'telegram-hook-secret', 'content-type': 'application/json' },
      body: JSON.stringify({ update_id: 90212, message: { message_id: 43, text: 'duplicate', chat: { id: 123 } } }),
    });
    const response = await handleMessengerWorkerWebhook(
      request,
      db,
      new URL(request.url),
      { [webhookName]: 'telegram-hook-secret' },
    );
    expect(await response?.json()).toMatchObject({ ok: true, duplicate: true });
    expect(writes).toHaveLength(1);
    expect(writes[0].sql).toContain('messenger_worker_events');
  });


  it('bridges approved external inbox messages into the matching D1 chat conversation', async () => {
    const { db, writes } = fakeDatabase(1, {
      id: 'chat-mapping-1',
      conversation_id: 'a8e7c4c0-f9c0-4b9d-9f7d-2f9f56f7b813',
      enabled: 1,
    });
    const request = new Request('https://darbandicommercial.ir/webhooks/messenger/telegram/' + connectionId, {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'telegram-hook-secret', 'content-type': 'application/json' },
      body: JSON.stringify({
        update_id: 90214,
        message: {
          message_id: 45,
          text: 'پیام ورودی به گفتگوی داخلی',
          chat: { id: -100123456789, type: 'supergroup' },
          from: { id: 7002, first_name: 'External Contact' },
        },
      }),
    });
    const response = await handleMessengerWorkerWebhook(
      request,
      db as Parameters<typeof handleMessengerWorkerWebhook>[1],
      new URL(request.url),
      { [webhookName]: 'telegram-hook-secret' },
    );
    expect(response?.status).toBe(200);
    const bridge = writes.find((write) => write.sql.includes('INSERT OR IGNORE INTO chat_v2_messages'));
    expect(bridge).toBeTruthy();
    expect(bridge?.values).toContain('پیام ورودی به گفتگوی داخلی');
    expect(bridge?.values).toContain('telegram');
    expect(bridge?.values).toContain('7002');
    expect(bridge?.values).toContain('External Contact');
  });

  it('keeps Bale webhook path-secret authentication and the existing URL shape', async () => {
    const { db, writes } = fakeDatabase();
    const baleConnection = {
      id: connectionId,
      organization_id: 'ad95fdf1-e0e2-439b-92b0-c20ab07cacdd',
      platform: 'bale' as const,
      external_account_id: '1025890643',
      display_name: 'Custom os',
      access_secret_name: 'BALE_BOT_TOKEN',
      webhook_secret_name: 'BALE_WEBHOOK_SECRET',
      config_json: '{}',
      enabled: 1,
    };
    const baleDb = {
      prepare(sql: string) {
        let values: unknown[] = [];
        return {
          bind(...args: unknown[]) { values = args; return this; },
          async first() { return sql.includes('FROM messenger_worker_connections') ? baleConnection : null; },
          async all() { return { results: [] }; },
          async run() { writes.push({ sql, values }); return { meta: { changes: 1 } }; },
        };
      },
    };
    const secret = 'bale-path-secret';
    const request = new Request('https://darbandicommercial.ir/webhooks/messenger/bale/' + connectionId + '/' + secret, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ update_id: 90213, message: { message_id: 44, text: 'سلام', chat: { id: 456, type: 'private' } } }),
    });
    const response = await handleMessengerWorkerWebhook(
      request,
      baleDb as Parameters<typeof handleMessengerWorkerWebhook>[1],
      new URL(request.url),
      { BALE_WEBHOOK_SECRET: secret },
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({ ok: true, accepted: true });
  });
});

describe('Messenger migration safety and default cutover gate', () => {
  it('keeps the D1 port and all messenger cron switches disabled by default', () => {
    const wrangler = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8');
    expect(wrangler).toContain('"MESSENGER_PORT_ENABLED": "false"');
    expect(wrangler).toContain('"CRON_MESSENGER_OUTBOX_ENABLED": "false"');
    expect(wrangler).toContain('"CRON_MESSENGER_DAILY_REPORT_ENABLED": "false"');
    expect(wrangler).toContain('"CRON_MESSENGER_ARCHIVE_ENABLED": "false"');
  });

  it('retains the unchanged Supabase gateway fallback when the D1 flag is off', () => {
    const worker = fs.readFileSync(path.join(root, 'worker/index.ts'), 'utf8');
    const gate = worker.indexOf("if (env.MESSENGER_PORT_ENABLED === 'true')");
    const fallback = worker.indexOf("'/functions/v1/messenger-gateway'", gate);
    expect(gate).toBeGreaterThan(-1);
    expect(fallback).toBeGreaterThan(gate);
    expect(worker).toContain("url.pathname.startsWith('/webhooks/messenger/')");
  });

  it('copies connection/chat metadata only and never copies secret values or drops legacy tables', () => {
    const migration = fs.readFileSync(
      path.join(root, 'migrations/cloudflare-d1/0025_messenger_worker_gateway.sql'),
      'utf8',
    );
    const fixedSecretMigration = fs.readFileSync(
      path.join(root, 'migrations/cloudflare-d1/0026_messenger_fixed_worker_secrets.sql'),
      'utf8',
    );
    expect(migration).toContain('FROM legacy_messenger_connections');
    expect(migration).toContain('FROM legacy_messenger_chats');
    expect(migration).toContain('MESSENGER_');
    expect(migration).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
    expect(migration).not.toContain('secret_ref,');
    expect(migration).not.toContain('webhook_secret_ref,');
    expect(fixedSecretMigration).toContain("'TELEGRAM_BOT_TOKEN'");
    expect(fixedSecretMigration).toContain("'TELEGRAM_WEBHOOK_SECRET'");
    expect(fixedSecretMigration).toContain("'BALE_BOT_TOKEN'");
    expect(fixedSecretMigration).toContain("'BALE_WEBHOOK_SECRET'");
    expect(fixedSecretMigration).not.toMatch(/\\bDROP\\s+(TABLE|COLUMN)\\b/i);
  });
});

describe('Messenger scheduled job guard', () => {
  it('does not query D1 unless the port and the specific cron switch are enabled', async () => {
    const db = {
      prepare() { throw new Error('D1 must not be queried while the feature is disabled'); },
    } as Parameters<typeof processMessengerWorkerScheduled>[0];
    await processMessengerWorkerScheduled(db, {
      MESSENGER_PORT_ENABLED: 'false',
      CRON_MESSENGER_OUTBOX_ENABLED: 'true',
      CRON_MESSENGER_DAILY_REPORT_ENABLED: 'true',
    }, '* * * * *');
    await processMessengerWorkerScheduled(db, {
      MESSENGER_PORT_ENABLED: 'true',
      CRON_MESSENGER_OUTBOX_ENABLED: 'false',
      CRON_MESSENGER_DAILY_REPORT_ENABLED: 'false',
    }, '* * * * *');
    await processMessengerWorkerScheduled(db, {
      MESSENGER_PORT_ENABLED: 'true',
      CRON_MESSENGER_OUTBOX_ENABLED: 'false',
      CRON_MESSENGER_DAILY_REPORT_ENABLED: 'true',
    }, '* * * * *');
  });
});

describe('Messenger Telegram file archive bridge', () => {
  it('restricts archive uploads to enabled same-organization Telegram file_archive chats', () => {
    const gateway = fs.readFileSync(path.join(root, 'worker/messenger-worker-gateway.ts'), 'utf8');
    expect(gateway).toContain("chat.purpose !== 'file_archive'");
    expect(gateway).toContain("connection.platform !== 'telegram'");
    expect(gateway).toContain('handleFileManagerUpload(');
    expect(gateway).toContain('FILE_ARCHIVE_FOLDER_NOT_CONFIGURED');
  });

  it('requires an explicit approved connection and chat when the D1 Messenger port is enabled', () => {
    const fileManager = fs.readFileSync(path.join(root, 'worker/file-manager-upload-api.ts'), 'utf8');
    expect(fileManager).toContain("conn.platform='telegram'");
    expect(fileManager).toContain("WHERE ch.organization_id=? AND ch.connection_id=? AND ch.external_chat_id=? AND ch.purpose='file_archive'");
    expect(fileManager).toContain('requestedConnectionId');
    expect(fileManager).toContain('requestedChatId');
    expect(fileManager).toContain('FILE_ARCHIVE_DESTINATION_INVALID');
    expect(fileManager).toContain('resolveMessengerSecret(env,\'telegram\',\'access\')');
    expect(fileManager).toContain("WHERE ch.organization_id=? AND ch.connection_id=? AND ch.external_chat_id=? AND ch.purpose='file_archive'");
    expect(fileManager).toContain("if (messengerPortEnabled)");
  });

  it('records remote file asset/location metadata and the outgoing Messenger document in D1', () => {
    const fileManager = fs.readFileSync(path.join(root, 'worker/file-manager-upload-api.ts'), 'utf8');
    expect(fileManager).toContain('INSERT OR IGNORE INTO file_assets');
    expect(fileManager).toContain('INSERT OR IGNORE INTO file_locations');
    expect(fileManager).toContain('INSERT OR IGNORE INTO messenger_worker_messages');
    expect(fileManager).toContain('completeUploadJob(env.MIGRATION_DB,profile,receipt,messengerPortEnabled)');
    expect(fileManager.toUpperCase()).not.toContain('DROP TABLE');
    expect(fileManager.toUpperCase()).not.toContain('DROP COLUMN');
  });

  it('resolves a Telegram download token by the stored connection when the D1 port is enabled', () => {
    const files = fs.readFileSync(path.join(root, 'worker/telegram-files-api.ts'), 'utf8');
    expect(files).toContain('COALESCE(fl.connection_id,json_extract(f.metadata');
    expect(files).toContain("resolveMessengerSecret(env,'telegram','access')");
    expect(files).toContain("'https://api.telegram.org/file/bot' + telegramToken + '/' + encodedPath");
    expect(files).not.toContain("'https://api.telegram.org/file/bot' + env.TELEGRAM_BOT_TOKEN");
  });

  it('passes fixed Worker bindings without exposing them to browser-facing APIs', () => {
    const worker = fs.readFileSync(path.join(root, 'worker/index.ts'), 'utf8');
    expect(worker).toContain("getFileManagerArchiveStatus(env.CUSTOMS_AUTH_DB, profile, { ...env, MIGRATION_DB: env.CUSTOMS_AUTH_DB })");
    expect(worker).toContain("{ ...env, MIGRATION_DB: env.CUSTOMS_AUTH_DB }");
    const secrets = fs.readFileSync(path.join(root, 'worker/messenger-worker-secrets.ts'), 'utf8');
    expect(secrets).toContain("'TELEGRAM_BOT_TOKEN'");
    expect(secrets).toContain("'BALE_BOT_TOKEN'");
    expect(secrets).not.toContain('console.log(');
    expect(secrets).not.toContain('console.info(');
    expect(secrets).not.toContain('console.debug(');
  });
});
