import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fileManagerUpload } = vi.hoisted(() => ({ fileManagerUpload: vi.fn() }));
vi.mock('../worker/file-manager-upload-api', () => ({ handleFileManagerUpload: fileManagerUpload }));
import fs from 'node:fs';
import path from 'node:path';
import {
  handleMessengerWorkerApi,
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
  function fakeDatabase(changes = 1, chatMapping: { id: string; conversation_id: string | null; enabled: number; purpose: string } | null = null) {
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
      purpose: 'inbox',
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
  it('keeps messenger background jobs disabled while the migrated D1 gateway is explicitly enabled', () => {
    const wrangler = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8');
    expect(wrangler).toContain('"MESSENGER_PORT_ENABLED": "true"');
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


describe('Messenger Telegram archive runtime authorization', () => {
  const profile = {
    id: 'user-owner-1',
    organization_id: 'org-primary',
    role: 'owner',
    is_active: true,
  };
  const connection = {
    id: connectionId,
    organization_id: 'org-primary',
    platform: 'telegram',
    external_account_id: 'bot-1',
    display_name: 'Telegram archive bot',
    access_secret_name: 'TELEGRAM_BOT_TOKEN',
    webhook_secret_name: 'TELEGRAM_WEBHOOK_SECRET',
    config_json: '{}',
    enabled: 1,
  };
  const chat = {
    id: 'chat-row-1',
    purpose: 'file_archive',
    shipment_id: 'shipment-1',
    client_id: 'client-1',
  };
  const folder = { id: 'folder-shipment-1' };

  const makeDb = (overrides: {
    connection?: typeof connection | null;
    chat?: typeof chat | null;
    folder?: typeof folder | null;
  } = {}) => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        const statement = {
          values: [] as unknown[],
          bind(...values: unknown[]) { this.values = values; return this; },
          async first() {
            calls.push({ sql, values: this.values });
            if (sql.includes('FROM messenger_worker_connections')) return overrides.connection === undefined ? connection : overrides.connection;
            if (sql.includes('FROM messenger_worker_chats')) return overrides.chat === undefined ? chat : overrides.chat;
            if (sql.includes('FROM file_manager_folders')) return overrides.folder === undefined ? folder : overrides.folder;
            return null;
          },
          async all() { calls.push({ sql, values: this.values }); return { results: [] }; },
          async run() { calls.push({ sql, values: this.values }); return { meta: { changes: 1 } }; },
        };
        return statement;
      },
    };
    return { db: db as unknown as Parameters<typeof handleMessengerWorkerApi>[1], calls };
  };

  const makeRequest = (options: {
    connection?: string;
    chatId?: string;
    folderId?: string;
    origin?: string;
  } = {}) => {
    const url = new URL('https://customs.example/api/messenger/uploads/' + (options.connection || connectionId));
    url.searchParams.set('chatId', options.chatId || '-100123456');
    url.searchParams.set('folderId', options.folderId || '4e4c2c24-8a72-4d27-8fa4-8a1234567890');
    return new Request(url.toString(), {
      method: 'POST',
      headers: { origin: options.origin || url.origin, 'content-type': 'application/octet-stream' },
      body: new Uint8Array([1, 2, 3]),
    });
  };

  beforeEach(() => {
    fileManagerUpload.mockReset();
    fileManagerUpload.mockResolvedValue(new Response(JSON.stringify({ ok: true, accepted: true }), {
      status: 202,
      headers: { 'content-type': 'application/json' },
    }));
  });

  it('rejects a connection owned by a different organization before reading chat or folder records', async () => {
    const { db, calls } = makeDb({ connection: { ...connection, organization_id: 'another-org' } });
    const request = makeRequest();
    const response = await handleMessengerWorkerApi(
      request, db, new URL(request.url), profile,
      { MESSENGER_PORT_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'test-token' },
    );

    expect(response?.status).toBe(404);
    expect(await response?.json()).toMatchObject({ ok: false, error: 'CONNECTION_NOT_FOUND' });
    expect(calls).toHaveLength(1);
    expect(calls[0].sql).toContain('FROM messenger_worker_connections');
    expect(calls[0].values).toEqual([connectionId]);
    expect(fileManagerUpload).not.toHaveBeenCalled();
  });

  it('rejects Bale connections without querying an archive chat', async () => {
    const { db, calls } = makeDb({ connection: { ...connection, platform: 'bale' } });
    const request = makeRequest();
    const response = await handleMessengerWorkerApi(
      request, db, new URL(request.url), profile,
      { MESSENGER_PORT_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'test-token' },
    );

    expect(response?.status).toBe(422);
    expect(await response?.json()).toMatchObject({ error: 'FILE_ARCHIVE_REQUIRES_TELEGRAM' });
    expect(calls).toHaveLength(1);
    expect(fileManagerUpload).not.toHaveBeenCalled();
  });

  it('rejects a same-organization chat that is not explicitly mapped as file_archive', async () => {
    const { db, calls } = makeDb({ chat: { ...chat, purpose: 'inbox' } });
    const request = makeRequest();
    const response = await handleMessengerWorkerApi(
      request, db, new URL(request.url), profile,
      { MESSENGER_PORT_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'test-token' },
    );

    expect(response?.status).toBe(403);
    expect(await response?.json()).toMatchObject({ error: 'FILE_ARCHIVE_CHAT_REQUIRED' });
    expect(calls).toHaveLength(2);
    expect(calls[1].values).toEqual([profile.organization_id, connectionId, '-100123456']);
    expect(fileManagerUpload).not.toHaveBeenCalled();
  });

  it('requires the folder to resolve in the chat shipment scope before forwarding', async () => {
    const { db, calls } = makeDb({ folder: null });
    const request = makeRequest();
    const response = await handleMessengerWorkerApi(
      request, db, new URL(request.url), profile,
      { MESSENGER_PORT_ENABLED: 'true', TELEGRAM_BOT_TOKEN: 'test-token' },
    );

    expect(response?.status).toBe(409);
    expect(await response?.json()).toMatchObject({ error: 'FILE_ARCHIVE_FOLDER_NOT_CONFIGURED' });
    expect(calls).toHaveLength(3);
    expect(calls[2].sql).toContain('shipment_id=?');
    expect(calls[2].values).toEqual([profile.organization_id, '4e4c2c24-8a72-4d27-8fa4-8a1234567890', chat.shipment_id]);
    expect(fileManagerUpload).not.toHaveBeenCalled();
  });

  it('forwards an authorized archive upload to File Manager with the exact scoped destination', async () => {
    const { db, calls } = makeDb();
    const request = makeRequest();
    const response = await handleMessengerWorkerApi(
      request, db, new URL(request.url), profile,
      {
        MESSENGER_PORT_ENABLED: 'true',
        TELEGRAM_BOT_TOKEN: 'fixed-telegram-worker-secret',
      },
    );

    expect(response?.status).toBe(202);
    expect(await response?.json()).toMatchObject({ ok: true, accepted: true });
    expect(calls).toHaveLength(3);
    expect(calls[2].sql).toContain('shipment_id=?');
    expect(calls[2].values).toEqual([profile.organization_id, '4e4c2c24-8a72-4d27-8fa4-8a1234567890', chat.shipment_id]);
    expect(fileManagerUpload).toHaveBeenCalledTimes(1);
    const [forwardedRequest, forwardedEnv, forwardedUrl, forwardedProfile] = fileManagerUpload.mock.calls[0];
    expect(forwardedRequest.url).toContain('/api/file-manager/uploads?');
    expect(forwardedUrl.pathname).toBe('/api/file-manager/uploads');
    expect(forwardedUrl.searchParams.get('folder_id')).toBe(folder.id);
    expect(forwardedUrl.searchParams.get('connection_id')).toBe(connectionId);
    expect(forwardedUrl.searchParams.get('chat_id')).toBe('-100123456');
    expect(forwardedEnv.MIGRATION_DB).toBe(db);
    expect(forwardedEnv.MESSENGER_PORT_ENABLED).toBe('true');
    expect(forwardedProfile).toBe(profile);
  });

  it('rejects cross-origin and non-manager uploads before querying D1', async () => {
    const { db, calls } = makeDb();
    const crossOrigin = makeRequest({ origin: 'https://attacker.example' });
    const crossOriginResponse = await handleMessengerWorkerApi(
      crossOrigin, db, new URL(crossOrigin.url), profile,
      { MESSENGER_PORT_ENABLED: 'true' },
    );
    expect(crossOriginResponse?.status).toBe(403);

    const nonManager = { ...profile, role: 'client' };
    const request = makeRequest();
    const roleResponse = await handleMessengerWorkerApi(
      request, db, new URL(request.url), nonManager,
      { MESSENGER_PORT_ENABLED: 'true' },
    );
    expect(roleResponse?.status).toBe(403);
    expect(calls).toHaveLength(0);
    expect(fileManagerUpload).not.toHaveBeenCalled();
  });
});
