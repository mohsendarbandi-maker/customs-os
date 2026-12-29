import { resolveMessengerSecret, type MessengerPlatform, type MessengerWorkerEnv } from './messenger-worker-secrets';
export { resolveMessengerSecret } from './messenger-worker-secrets';
import { handleFileManagerUpload } from './file-manager-upload-api';
import type { FileManagerD1Database } from './file-manager-api';
import { buildShipmentReportData, formatShipmentReport, type ShipmentReportDatabase } from './shipment-report-core';
import { handleShipmentReportAutomationApi, processShipmentReportSchedules, type ShipmentReportAutomationDatabase } from './shipment-report-automation';

interface MessengerStatement {
  bind(...values: unknown[]): MessengerStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface MessengerDatabase {
  prepare(sql: string): MessengerStatement;
}
interface MessengerProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id?: string | null;
}
type MessengerConnection = {
  id: string;
  organization_id: string;
  platform: MessengerPlatform;
  external_account_id: string;
  display_name: string;
  access_secret_name: string;
  webhook_secret_name: string;
  config_json: string;
  enabled: number;
};
type MessengerChat = {
  id: string;
  organization_id: string;
  connection_id: string;
  external_chat_id: string;
  chat_type: string;
  purpose: string;
  display_name: string | null;
  shipment_id: string | null;
  conversation_id: string | null;
  client_id: string | null;
  shipment_report_enabled: number;
  enabled: number;
};
type InboundMedia = {
  id: string;
  unique: string | null;
  name: string;
  mime: string;
  size: number | null;
  type: string;
};
const messengerJson = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
  },
});
const messengerFail = (error: string, status = 400) => messengerJson({ ok: false, error }, status);
const isMessengerManager = (profile: MessengerProfile) => ['owner', 'admin'].includes(profile.role);
const isMessengerPlatform = (value: unknown): value is MessengerPlatform => value === 'telegram' || value === 'bale';
const messengerUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isMessengerUuid = (value: string) => messengerUuid.test(value);


function messengerConstantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function messengerBotBase(platform: MessengerPlatform, token: string): string {
  return platform === 'telegram'
    ? 'https://api.telegram.org/bot' + token + '/'
    : 'https://tapi.bale.ai/bot' + token + '/';
}

async function messengerProvider(
  token: string,
  platform: MessengerPlatform,
  method: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch(messengerBotBase(platform, token) + method, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !data || data.ok === false || data.error) {
    throw new Error(platform.toUpperCase() + '_API_' + response.status);
  }
  return data;
}

async function readMessengerConnection(
  db: MessengerDatabase,
  id: string,
  enabledOnly = true,
): Promise<MessengerConnection | null> {
  if (!isMessengerUuid(id)) return null;
  const suffix = enabledOnly ? ' AND enabled=1' : '';
  return db.prepare(
    'SELECT id,organization_id,platform,external_account_id,display_name,access_secret_name,' +
    'webhook_secret_name,config_json,enabled FROM messenger_worker_connections WHERE id=?' + suffix,
  ).bind(id).first<MessengerConnection>();
}

async function readMessengerToken(
  env: MessengerWorkerEnv,
  connection: MessengerConnection,
  kind: 'access' | 'webhook',
): Promise<string> {
  const value = resolveMessengerSecret(env, connection.platform, kind);
  if (!value) throw new Error(kind === 'access' ? 'MESSENGER_ACCESS_SECRET_MISSING' : 'MESSENGER_WEBHOOK_SECRET_MISSING');
  return value;
}

async function readMessengerJson(request: Request, limit = 128 * 1024): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > limit) throw new Error('REQUEST_TOO_LARGE');
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('INVALID_JSON');
  return parsed as Record<string, unknown>;
}

function messengerCleanText(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.replaceAll(String.fromCharCode(0), '').trim().slice(0, max) : '';
}

function messengerMedia(message: Record<string, unknown>): InboundMedia | null {
  for (const type of ['document', 'video', 'audio', 'voice', 'animation', 'video_note']) {
    const raw = message[type];
    if (!raw || typeof raw !== 'object') continue;
    const file = raw as Record<string, unknown>;
    if (typeof file.file_id !== 'string' || !file.file_id) continue;
    return {
      id: file.file_id,
      unique: typeof file.file_unique_id === 'string' ? file.file_unique_id : null,
      name: messengerCleanText(file.file_name, 180) || (type === 'voice' ? 'voice.ogg' : type + '.bin'),
      mime: messengerCleanText(file.mime_type, 120) || 'application/octet-stream',
      size: Number.isSafeInteger(Number(file.file_size)) && Number(file.file_size) > 0 ? Number(file.file_size) : null,
      type,
    };
  }
  const photos = message.photo;
  if (Array.isArray(photos) && photos.length) {
    const file = photos[photos.length - 1] as Record<string, unknown>;
    if (typeof file.file_id === 'string' && file.file_id) {
      return {
        id: file.file_id,
        unique: typeof file.file_unique_id === 'string' ? file.file_unique_id : null,
        name: 'photo.jpg',
        mime: 'image/jpeg',
        size: Number.isSafeInteger(Number(file.file_size)) && Number(file.file_size) > 0 ? Number(file.file_size) : null,
        type: 'photo',
      };
    }
  }
  return null;
}

function messengerJsonSummary(value: Record<string, unknown>): string {
  return JSON.stringify(value).slice(0, 12000);
}

async function ensureMessengerEvent(
  db: MessengerDatabase,
  connection: MessengerConnection,
  eventId: string,
  eventType: string,
): Promise<boolean> {
  const result = await db.prepare(
    'INSERT OR IGNORE INTO messenger_worker_events ' +
    '(id,organization_id,connection_id,external_event_id,event_type,status,attempt_count,received_at) ' +
    "VALUES (?,?,?,?,?,'received',0,?)",
  ).bind(crypto.randomUUID(), connection.organization_id, connection.id, eventId, eventType, new Date().toISOString()).run();
  return Number(result.meta?.changes || 0) > 0;
}

async function saveMessengerInbound(
  db: MessengerDatabase,
  connection: MessengerConnection,
  chatId: string,
  messageId: string,
  senderId: string | null,
  senderName: string | null,
  text: string,
  media: InboundMedia | null,
  rawSummary: Record<string, unknown>,
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.prepare(
    'SELECT id,conversation_id,enabled,purpose FROM messenger_worker_chats WHERE connection_id=? AND external_chat_id=?',
  ).bind(connection.id, chatId).first<{ id: string; conversation_id: string | null; enabled: number; purpose: string }>();
  if (!existing) {
    await db.prepare(
      'INSERT OR IGNORE INTO messenger_worker_chats ' +
      '(id,organization_id,connection_id,external_chat_id,chat_type,purpose,display_name,enabled,created_at,updated_at) ' +
      "VALUES (?,?,?,?,'unknown','inbox',?,0,?,?)",
    ).bind(
      crypto.randomUUID(), connection.organization_id, connection.id, chatId,
      senderName || 'گفتگوی کشف‌شده', now, now,
    ).run();
  }
  const messageType = media ? (media.type === 'voice' ? 'voice' : 'document') : 'text';
  await db.prepare(
    'INSERT OR IGNORE INTO messenger_worker_messages ' +
    '(id,organization_id,connection_id,external_chat_id,direction,message_type,external_message_id,' +
    'sender_external_id,sender_name,text_body,file_name,file_mime_type,file_size_bytes,external_file_id,' +
    'status,payload_summary,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  ).bind(
    crypto.randomUUID(), connection.organization_id, connection.id, chatId, 'inbound', messageType,
    messageId, senderId, senderName, text || null, media?.name || null, media?.mime || null,
    media?.size || null, media?.id || null, 'received', messengerJsonSummary(rawSummary), now,
  ).run();

  const bridgeBody = text || (media ? '📎 فایل دریافت شد: ' + media.name : '');
  if (existing?.enabled && existing.purpose === 'inbox' && existing.conversation_id && bridgeBody) {
    const conversation = await db.prepare(
      'SELECT id FROM chat_v2_conversations WHERE id=? AND organization_id=? AND deleted_at IS NULL LIMIT 1',
    ).bind(existing.conversation_id, connection.organization_id).first<{ id: string }>();
    if (conversation) {
      await db.prepare(
        'INSERT OR IGNORE INTO chat_v2_messages ' +
        '(id,organization_id,conversation_id,sender_id,client_uuid,message_type,body,delivery_status,' +
        'external_platform,external_connection_id,external_chat_id,external_message_id,external_sender_id,' +
        "external_sender_name,created_at,updated_at) VALUES (?,?,?,NULL,?,'text',?,'delivered',?,?,?,?,?,?,?,?)",
      ).bind(
        crypto.randomUUID(), connection.organization_id, existing.conversation_id, crypto.randomUUID(),
        bridgeBody.slice(0, 8000), connection.platform, connection.id, chatId, messageId,
        senderId, senderName, now, now,
      ).run();
      await db.prepare(
        'UPDATE chat_v2_conversations SET updated_at=? WHERE id=? AND organization_id=?',
      ).bind(now, existing.conversation_id, connection.organization_id).run();
    }
  }
}

async function messengerWebhook(
  request: Request,
  db: MessengerDatabase,
  url: URL,
  env: MessengerWorkerEnv,
): Promise<Response | null> {
  const match = url.pathname.match(/^\/webhooks\/messenger\/(telegram|bale)\/([0-9a-f-]{36})(?:\/([A-Za-z0-9_-]+))?$/i);
  if (!match) return null;
  if (request.method !== 'POST') return messengerFail('METHOD_NOT_ALLOWED', 405);
  const platform = match[1].toLowerCase() as MessengerPlatform;
  const connection = await readMessengerConnection(db, match[2], true);
  if (!connection || connection.platform !== platform) return messengerFail('CONNECTION_NOT_FOUND', 404);

  let webhookSecret: string;
  try {
    webhookSecret = await readMessengerToken(env, connection, 'webhook');
  } catch {
    return messengerFail('WEBHOOK_SECRET_NOT_CONFIGURED', 503);
  }
  if (platform === 'telegram') {
    if (!messengerConstantTimeEqual(request.headers.get('x-telegram-bot-api-secret-token') || '', webhookSecret)) {
      return messengerFail('WEBHOOK_FORBIDDEN', 403);
    }
  } else if (!match[3] || !messengerConstantTimeEqual(match[3], webhookSecret)) {
    return messengerFail('WEBHOOK_FORBIDDEN', 403);
  }

  let update: Record<string, unknown>;
  try {
    update = await readMessengerJson(request, 1024 * 1024);
  } catch (error) {
    return messengerFail(error instanceof Error ? error.message : 'INVALID_JSON', 400);
  }
  const updateId = String(update.update_id ?? update.updateId ?? '');
  if (!updateId || updateId.length > 200) return messengerFail('WEBHOOK_EVENT_ID_MISSING', 400);
  const eventType = platform + '-update';
  let inserted: boolean;
  try {
    inserted = await ensureMessengerEvent(db, connection, updateId, eventType);
  } catch {
    return messengerFail('WEBHOOK_EVENT_SAVE_FAILED', 503);
  }
  if (!inserted) return messengerJson({ ok: true, duplicate: true });

  try {
    const message = (update.message || update.channel_post || update.edited_message || update.edited_channel_post || {}) as Record<string, unknown>;
    const chat = message.chat && typeof message.chat === 'object' ? message.chat as Record<string, unknown> : {};
    const sender = message.from && typeof message.from === 'object' ? message.from as Record<string, unknown> : {};
    const chatId = chat.id === undefined || chat.id === null ? '' : String(chat.id);
    const messageId = message.message_id === undefined || message.message_id === null ? '' : String(message.message_id);
    const text = messengerCleanText(message.text || message.caption, 10000);
    const senderId = sender.id === undefined || sender.id === null ? null : String(sender.id);
    const senderName = messengerCleanText(
      [sender.first_name, sender.last_name].filter((part) => typeof part === 'string').join(' ') || sender.username,
      120,
    ) || null;
    const media = messengerMedia(message);

    if (chatId && messageId && (text || media)) {
      await saveMessengerInbound(db, connection, chatId, messageId, senderId, senderName, text, media, {
        updateId,
        chatType: typeof chat.type === 'string' ? chat.type : 'unknown',
        hasMedia: Boolean(media),
      });
    }
    await db.prepare(
      "UPDATE messenger_worker_events SET status='processed',processed_at=? WHERE connection_id=? AND external_event_id=? AND event_type=?",
    ).bind(new Date().toISOString(), connection.id, updateId, eventType).run();
    return messengerJson({ ok: true, accepted: true });
  } catch (error) {
    const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 96) : 'WEBHOOK_PROCESSING_FAILED';
    await db.prepare(
      "UPDATE messenger_worker_events SET status='failed',attempt_count=attempt_count+1,error_code=? WHERE connection_id=? AND external_event_id=? AND event_type=?",
    ).bind(code, connection.id, updateId, eventType).run();
    return messengerFail('WEBHOOK_PROCESSING_FAILED', 500);
  }
}

export async function handleMessengerWorkerWebhook(
  request: Request,
  db: MessengerDatabase,
  url: URL,
  env: MessengerWorkerEnv,
): Promise<Response | null> {
  return messengerWebhook(request, db, url, env);
}

export async function handleMessengerWorkerApi(
  request: Request,
  db: MessengerDatabase,
  url: URL,
  profile: MessengerProfile,
  env: MessengerWorkerEnv,
): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/messenger/')) return null;
  if (!isMessengerManager(profile)) return messengerFail('FORBIDDEN', 403);
  const origin = request.headers.get('origin');
  if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return messengerFail('ORIGIN_FORBIDDEN', 403);
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  const path = url.pathname;

  try {
    if (path === '/api/messenger/shipment-report-automation') {
      return await handleShipmentReportAutomationApi(request, db as unknown as ShipmentReportAutomationDatabase, url, profile, env);
    }
    if (path === '/api/messenger/health' && request.method === 'GET') {
      return messengerJson({
        ok: true,
        port: 'cloudflare-d1',
        platforms: ['telegram', 'bale'],
        secrets: {
          telegramAccess: Boolean(resolveMessengerSecret(env, 'telegram', 'access')),
          telegramWebhook: Boolean(resolveMessengerSecret(env, 'telegram', 'webhook')),
          baleAccess: Boolean(resolveMessengerSecret(env, 'bale', 'access')),
          baleWebhook: Boolean(resolveMessengerSecret(env, 'bale', 'webhook')),
        },
      });
    }
    if (path === '/api/messenger/connections' && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,organization_id,platform,external_account_id,display_name,enabled,created_at,updated_at ' +
        'FROM messenger_worker_connections WHERE organization_id=? ORDER BY created_at DESC',
      ).bind(profile.organization_id).all();
      return messengerJson({ ok: true, connections: rows.results });
    }
    if (path === '/api/messenger/connections' && request.method === 'POST') {
      const body = await readMessengerJson(request);
      const platform = body.platform;
      if (!isMessengerPlatform(platform)) return messengerFail('INVALID_MESSENGER_PLATFORM', 422);
      const token = resolveMessengerSecret(env, platform, 'access');
      if (!token) return messengerFail('ACCESS_SECRET_NOT_CONFIGURED', 503);
      let info: Record<string, unknown>;
      try {
        info = await messengerProvider(token, platform, 'getMe');
      } catch (error) {
        const code = error instanceof Error ? error.message : 'BOT_TEST_FAILED';
        return messengerJson({ ok: false, error: 'BOT_CONNECTION_TEST_FAILED', providerError: code }, 502);
      }
      const account = info.result && typeof info.result === 'object' ? info.result as Record<string, unknown> : {};
      const externalAccountId = String(account.id || '');
      if (!externalAccountId) return messengerFail('BOT_ACCOUNT_ID_MISSING', 502);
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const displayName = messengerCleanText(body.displayName, 120) || messengerCleanText(account.username, 120) || platform;
      await db.prepare(
        'INSERT OR IGNORE INTO messenger_worker_connections ' +
        '(id,organization_id,platform,external_account_id,display_name,access_secret_name,webhook_secret_name,config_json,enabled,created_by,created_at,updated_at) ' +
        'VALUES (?,?,?,?,?,?,?,?,1,?,?,?)',
      ).bind(
        id, profile.organization_id, platform, externalAccountId, displayName,
        platform === 'telegram' ? 'TELEGRAM_BOT_TOKEN' : 'BALE_BOT_TOKEN',
        platform === 'telegram' ? 'TELEGRAM_WEBHOOK_SECRET' : 'BALE_WEBHOOK_SECRET',
        JSON.stringify({ username: account.username || null, firstName: account.first_name || null }),
        profile.id, now, now,
      ).run();
      const saved = await db.prepare(
        'SELECT id,organization_id,platform,external_account_id,display_name,enabled,created_at,updated_at ' +
        'FROM messenger_worker_connections WHERE organization_id=? AND platform=? AND external_account_id=? LIMIT 1',
      ).bind(profile.organization_id, platform, externalAccountId).first();
      return messengerJson({ ok: true, connection: saved, account: { id: externalAccountId, username: account.username || null } }, 201);
    }
    if (path === '/api/messenger/chats' && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,shipment_report_enabled,conversation_id,client_id,enabled,created_at ' +
        'FROM messenger_worker_chats WHERE organization_id=? ORDER BY created_at DESC',
      ).bind(profile.organization_id).all();
      return messengerJson({ ok: true, chats: rows.results });
    }
    if (path === '/api/messenger/chats' && request.method === 'POST') {
      const body = await readMessengerJson(request);
      const connectionId = String(body.connectionId || '');
      const externalChatId = messengerCleanText(body.externalChatId, 200);
      const purpose = String(body.purpose || 'inbox');
      const chatType = String(body.chatType || 'unknown');
      const conversationId = typeof body.conversationId === 'string' && body.conversationId ? body.conversationId : null;
      const displayName = messengerCleanText(body.displayName, 120) || null;
      const shipmentId = purpose === 'daily_report' ? messengerCleanText(body.shipmentId, 128) || null : null;
      const shipmentReportEnabled = purpose === 'daily_report' && body.shipmentReportEnabled === true ? 1 : 0;
      if (!isMessengerUuid(connectionId) || !externalChatId ||
          !['inbox','file_archive','daily_report','shipment_notifications','shipment'].includes(purpose) ||
          !['private','group','channel','business','unknown'].includes(chatType)) {
        return messengerFail('INVALID_CHAT_INPUT', 422);
      }
      const connection = await db.prepare(
        'SELECT id FROM messenger_worker_connections WHERE id=? AND organization_id=?',
      ).bind(connectionId, profile.organization_id).first<{ id: string }>();
      if (!connection) return messengerFail('CONNECTION_NOT_FOUND', 404);
      if (shipmentReportEnabled && purpose !== 'daily_report') return messengerFail('SHIPMENT_REPORT_REQUIRES_DAILY_REPORT_DESTINATION', 422);
      if (shipmentId) {
        const shipment = await db.prepare('SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1')
          .bind(shipmentId, profile.organization_id).first<{ id: string }>();
        if (!shipment) return messengerFail('SHIPMENT_NOT_FOUND', 404);
      }
      if (['inbox','shipment_notifications','shipment'].includes(purpose)) {
        if (!conversationId || !isMessengerUuid(conversationId)) return messengerFail('INTERNAL_CONVERSATION_REQUIRED', 422);
        const conversation = await db.prepare(
          'SELECT id FROM chat_conversations WHERE id=? AND organization_id=? AND deleted_at IS NULL',
        ).bind(conversationId, profile.organization_id).first<{ id: string }>();
        if (!conversation) return messengerFail('CONVERSATION_NOT_FOUND', 404);
        const membership = await db.prepare(
          'SELECT id FROM chat_conversation_members WHERE conversation_id=? AND organization_id=? AND user_id=? AND left_at IS NULL',
        ).bind(conversationId, profile.organization_id, profile.id).first<{ id: string }>();
        if (!membership) return messengerFail('CONVERSATION_ACCESS_DENIED', 403);
      }
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      await db.prepare(
        'INSERT INTO messenger_worker_chats ' +
        '(id,organization_id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,shipment_report_enabled,conversation_id,enabled,created_at,updated_at) ' +
        'VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?) ' +
        'ON CONFLICT(connection_id,external_chat_id) DO UPDATE SET chat_type=excluded.chat_type,purpose=excluded.purpose,' +
        'display_name=excluded.display_name,' +
        'shipment_id=CASE WHEN excluded.purpose=\'daily_report\' THEN excluded.shipment_id ELSE messenger_worker_chats.shipment_id END,' +
        'shipment_report_enabled=CASE WHEN excluded.purpose=\'daily_report\' THEN excluded.shipment_report_enabled ELSE 0 END,' +
        'conversation_id=excluded.conversation_id,enabled=1,updated_at=excluded.updated_at',
      ).bind(id, profile.organization_id, connectionId, externalChatId, chatType, purpose, displayName, shipmentId, shipmentReportEnabled, conversationId, now, now).run();
      const saved = await db.prepare(
        'SELECT id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,shipment_report_enabled,conversation_id,client_id,enabled ' +
        'FROM messenger_worker_chats WHERE connection_id=? AND external_chat_id=?',
      ).bind(connectionId, externalChatId).first();
      return messengerJson({ ok: true, chat: saved }, 201);
    }
    if (path === '/api/messenger/messages' && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,connection_id,direction,message_type,external_message_id,external_chat_id,sender_name,text_body,' +
        'file_name,file_mime_type,file_size_bytes,status,payload_summary,error_code,created_at,sent_at ' +
        'FROM messenger_worker_messages WHERE organization_id=? ORDER BY created_at DESC LIMIT 100',
      ).bind(profile.organization_id).all<Record<string, unknown>>();
      const messages = rows.results.map((row) => {
        let summary: Record<string, unknown> = {};
        try { summary = JSON.parse(String(row.payload_summary || '{}')) as Record<string, unknown>; } catch { /* keep empty summary */ }
        return { ...row, payload_summary: summary };
      });
      return messengerJson({ ok: true, messages });
    }
    if (path === '/api/messenger/messages' && request.method === 'POST') {
      const body = await readMessengerJson(request);
      const connectionId = String(body.connectionId || '');
      const chatId = messengerCleanText(body.chatId, 200);
      const text = messengerCleanText(body.text, 4000);
      if (!isMessengerUuid(connectionId) || !chatId || !text) return messengerFail('INVALID_MESSAGE', 422);
      const connection = await readMessengerConnection(db, connectionId, true);
      if (!connection || connection.organization_id !== profile.organization_id) return messengerFail('CONNECTION_NOT_FOUND', 404);
      const chat = await db.prepare(
        'SELECT id FROM messenger_worker_chats WHERE organization_id=? AND connection_id=? AND external_chat_id=? AND enabled=1',
      ).bind(profile.organization_id, connection.id, chatId).first<{ id: string }>();
      if (!chat) return messengerFail('CHAT_NOT_ALLOWED', 403);
      let token: string;
      try { token = await readMessengerToken(env, connection, 'access'); }
      catch { return messengerFail('ACCESS_SECRET_NOT_CONFIGURED', 503); }
      const now = new Date().toISOString();
      try {
        const sent = await messengerProvider(token, connection.platform, 'sendMessage', {
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        });
        const result = sent.result && typeof sent.result === 'object' ? sent.result as Record<string, unknown> : {};
        const externalMessageId = String(result.message_id || '');
        await db.prepare(
          'INSERT INTO messenger_worker_messages ' +
          '(id,organization_id,connection_id,external_chat_id,direction,message_type,external_message_id,text_body,status,payload_summary,created_at,sent_at) ' +
          "VALUES (?,?,?,?,?,'text',?,?,'sent',?,?,?)",
        ).bind(
          crypto.randomUUID(), profile.organization_id, connection.id, chatId, 'outbound',
          externalMessageId || null, text, messengerJsonSummary({ source: 'customs_os', senderId: profile.id }),
          now, now,
        ).run();
        return messengerJson({ ok: true, status: 'sent', externalMessageId });
      } catch (error) {
        const code = error instanceof Error ? error.message : 'SEND_FAILED';
        await db.prepare(
          'INSERT INTO messenger_worker_messages ' +
          '(id,organization_id,connection_id,external_chat_id,direction,message_type,text_body,status,error_code,payload_summary,created_at) ' +
          "VALUES (?,?,?,?,?,'text',?,'failed',?,?,?)",
        ).bind(
          crypto.randomUUID(), profile.organization_id, connection.id, chatId, 'outbound', text,
          code, messengerJsonSummary({ source: 'customs_os', senderId: profile.id }), now,
        ).run();
        return messengerFail('MESSAGE_SEND_FAILED', 502);
      }
    }
    const test = path.match(/^\/api\/messenger\/connections\/([0-9a-f-]{36})\/test$/i);
    if (test && request.method === 'POST') {
      const connection = await readMessengerConnection(db, test[1], false);
      if (!connection || connection.organization_id !== profile.organization_id) return messengerFail('CONNECTION_NOT_FOUND', 404);
      let token: string;
      try { token = await readMessengerToken(env, connection, 'access'); }
      catch { return messengerFail('ACCESS_SECRET_NOT_CONFIGURED', 503); }
      try {
        const info = await messengerProvider(token, connection.platform, 'getMe');
        const account = info.result && typeof info.result === 'object' ? info.result as Record<string, unknown> : {};
        return messengerJson({
          ok: true,
          account: {
            id: String(account.id || ''),
            username: account.username || null,
            firstName: account.first_name || null,
          },
        });
      } catch (error) {
        const providerError = error instanceof Error ? error.message : 'BOT_TEST_FAILED';
        return messengerJson({ ok: false, error: 'BOT_CONNECTION_TEST_FAILED', providerError }, 502);
      }
    }
    const register = path.match(/^\/api\/messenger\/connections\/([0-9a-f-]{36})\/register-webhook$/i);
    if (register && request.method === 'POST') {
      const connection = await readMessengerConnection(db, register[1], false);
      if (!connection || connection.organization_id !== profile.organization_id) return messengerFail('CONNECTION_NOT_FOUND', 404);
      const token = await readMessengerToken(env, connection, 'access');
      const webhookSecret = await readMessengerToken(env, connection, 'webhook');
      const webhookUrl = connection.platform === 'telegram'
        ? url.origin + '/webhooks/messenger/telegram/' + connection.id
        : url.origin + '/webhooks/messenger/bale/' + connection.id + '/' + webhookSecret;
      await messengerProvider(token, connection.platform, 'setWebhook', connection.platform === 'telegram'
        ? { url: webhookUrl, secret_token: webhookSecret, allowed_updates: ['message','channel_post','edited_message','edited_channel_post'] }
        : { url: webhookUrl });
      return messengerJson({ ok: true, webhookUrl });
    }
    const upload = path.match(/^\/api\/messenger\/uploads\/([0-9a-f-]{36})$/i);
    if (upload && request.method === 'POST') {
      const connection = await readMessengerConnection(db, upload[1], true);
      if (!connection || connection.organization_id !== profile.organization_id) {
        return messengerFail('CONNECTION_NOT_FOUND', 404);
      }
      if (connection.platform !== 'telegram') return messengerFail('FILE_ARCHIVE_REQUIRES_TELEGRAM', 422);
      const chatId = messengerCleanText(url.searchParams.get('chatId'), 200);
      if (!chatId || !/^-?\d{1,20}$/.test(chatId)) return messengerFail('CHAT_ID_INVALID', 422);
      const chat = await db.prepare(
        'SELECT id,purpose,shipment_id,client_id FROM messenger_worker_chats ' +
        'WHERE organization_id=? AND connection_id=? AND external_chat_id=? AND enabled=1 LIMIT 1',
      ).bind(profile.organization_id, connection.id, chatId)
        .first<{ id: string; purpose: string; shipment_id: string | null; client_id: string | null }>();
      if (!chat || chat.purpose !== 'file_archive') return messengerFail('FILE_ARCHIVE_CHAT_REQUIRED', 403);

      const requestedFolderId = messengerCleanText(url.searchParams.get('folderId'), 64);
      let folder: { id: string } | null = null;
      if (requestedFolderId) {
        if (!messengerUuid.test(requestedFolderId)) return messengerFail('INVALID_FOLDER_ID', 422);
        const scopeSql = chat.shipment_id
          ? ' AND shipment_id=?'
          : chat.client_id
            ? ' AND client_id=?'
            : " AND folder_type='root' AND parent_id IS NULL";
        const stmt = db.prepare(
          'SELECT id FROM file_manager_folders WHERE organization_id=? AND id=?' + scopeSql + ' LIMIT 1',
        );
        folder = chat.shipment_id
          ? await stmt.bind(profile.organization_id, requestedFolderId, chat.shipment_id).first<{ id: string }>()
          : chat.client_id
            ? await stmt.bind(profile.organization_id, requestedFolderId, chat.client_id).first<{ id: string }>()
            : await stmt.bind(profile.organization_id, requestedFolderId).first<{ id: string }>();
      } else if (chat.shipment_id) {
        folder = await db.prepare(
          "SELECT id FROM file_manager_folders WHERE organization_id=? AND shipment_id=? AND folder_type='shipment' ORDER BY created_at LIMIT 1",
        ).bind(profile.organization_id, chat.shipment_id).first<{ id: string }>();
      } else if (chat.client_id) {
        folder = await db.prepare(
          "SELECT id FROM file_manager_folders WHERE organization_id=? AND client_id=? AND folder_type='client' ORDER BY created_at LIMIT 1",
        ).bind(profile.organization_id, chat.client_id).first<{ id: string }>();
      } else {
        folder = await db.prepare(
          "SELECT id FROM file_manager_folders WHERE organization_id=? AND folder_type='root' AND parent_id IS NULL ORDER BY created_at LIMIT 1",
        ).bind(profile.organization_id).first<{ id: string }>();
      }
      if (!folder) return messengerFail('FILE_ARCHIVE_FOLDER_NOT_CONFIGURED', 409);

      const archiveUrl = new URL(url.toString());
      archiveUrl.pathname = '/api/file-manager/uploads';
      archiveUrl.searchParams.set('folder_id', folder.id);
      archiveUrl.searchParams.set('connection_id', connection.id);
      archiveUrl.searchParams.set('chat_id', chatId);
      const archiveRequest = new Request(archiveUrl.toString(), request);
      return handleFileManagerUpload(
        archiveRequest,
        { ...env, MIGRATION_DB: db as unknown as FileManagerD1Database },
        archiveUrl,
        profile,
      );
    }
    if (path.startsWith('/api/messenger/uploads/') || path.startsWith('/api/messenger/transfers') ||
        path.startsWith('/api/messenger/files/') || path.startsWith('/api/messenger/documents/')) {
      return messengerFail('MESSENGER_ARCHIVE_NOT_MIGRATED', 501);
    }
    return messengerFail('METHOD_OR_ROUTE_NOT_ALLOWED', 405);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'MESSENGER_OPERATION_FAILED';
    return messengerFail(code === 'CONNECTION_NOT_FOUND' ? code : 'MESSENGER_OPERATION_FAILED', code === 'CONNECTION_NOT_FOUND' ? 404 : 503);
  }
}


type MessengerReportChat = {
  id: string;
  organization_id: string;
  connection_id: string;
  external_chat_id: string;
};
type MessengerOutboxRow = {
  id: string;
  organization_id: string;
  connection_id: string;
  messenger_chat_id: string;
  chat_message_id: string;
  external_chat_id: string;
  attempt_count: number;
  status: string;
};
const tehranParts = (date: Date) => {
  const values = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const map = new Map(values.map((part) => [part.type, part.value]));
  return { year: Number(map.get('year')), month: Number(map.get('month')), day: Number(map.get('day')) };
};
function tehranMidnightUtc(dateText: string): string {
  const [year, month, day] = dateText.split('-').map(Number);
  const guess = Date.UTC(year, month - 1, day);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(guess));
  const map = new Map(parts.map((part) => [part.type, part.value]));
  const zonedAsUtc = Date.UTC(
    Number(map.get('year')), Number(map.get('month')) - 1, Number(map.get('day')),
    Number(map.get('hour')), Number(map.get('minute')), Number(map.get('second')),
  );
  return new Date(guess - (zonedAsUtc - guess)).toISOString();
}
function tehranReportWindow(now = new Date()) {
  const current = tehranParts(now);
  const today = String(current.year) + '-' + String(current.month).padStart(2, '0') + '-' + String(current.day).padStart(2, '0');
  const yesterdayDate = new Date(Date.UTC(current.year, current.month - 1, current.day - 1));
  const yesterday = String(yesterdayDate.getUTCFullYear()) + '-' +
    String(yesterdayDate.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(yesterdayDate.getUTCDate()).padStart(2, '0');
  return { today, reportDate: yesterday, start: tehranMidnightUtc(yesterday), end: tehranMidnightUtc(today) };
}
const faNumber = (value: unknown) => new Intl.NumberFormat('fa-IR').format(Number(value || 0));
const reportText = (snapshot: Record<string, unknown>) => {
  const reportDate = String(snapshot.report_date || '');
  const dateLabel = reportDate
    ? new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran', dateStyle: 'long' })
      .format(new Date(tehranMidnightUtc(reportDate)))
    : 'نامشخص';
  const lines = [
    '📊 گزارش روزانه عملیات گمرکی',
    '📅 تاریخ: ' + dateLabel,
    '',
    '📦 شاخص‌های کلی',
    '• کل محموله‌ها: ' + faNumber(snapshot.total_shipments),
    '• محموله‌های به‌روزشده: ' + faNumber(snapshot.shipments_updated),
    '• کل پرونده‌ها: ' + faNumber(snapshot.total_cases),
    '• پرونده‌های ایجادشده: ' + faNumber(snapshot.cases_created),
    '• اظهارنامه‌های ایجادشده: ' + faNumber(snapshot.declarations_created),
    '• محموله‌های در انتظار درب خروج: ' + faNumber(snapshot.ship_pass_pending),
    '• یادآورهای باز: ' + faNumber(snapshot.open_reminders),
    '• یادآورهای معوق: ' + faNumber(snapshot.overdue_reminders),
    '• کارهای تکمیل‌شده: ' + faNumber(snapshot.completed_work_count),
  ];
  const latest = Array.isArray(snapshot.latest_shipments) ? snapshot.latest_shipments as Record<string, unknown>[] : [];
  const completed = Array.isArray(snapshot.completed_work) ? snapshot.completed_work as Record<string, unknown>[] : [];
  const pending = Array.isArray(snapshot.pending_work) ? snapshot.pending_work as Record<string, unknown>[] : [];
  const passes = Array.isArray(snapshot.pending_ship_passes) ? snapshot.pending_ship_passes as Record<string, unknown>[] : [];
  const changes = Array.isArray(snapshot.recent_changes) ? snapshot.recent_changes as Record<string, unknown>[] : [];
  if (latest.length) {
    lines.push('', '🚢 آخرین محموله‌های به‌روزشده');
    for (const item of latest.slice(0, 5)) {
      const title = messengerCleanText(item.display_name, 90) || messengerCleanText(item.bill_of_lading_no, 50) || 'محموله';
      const client = messengerCleanText(item.client_name, 70);
      const status = messengerCleanText(item.current_status, 50);
      lines.push('• ' + title + (client ? ' — ' + client : '') + (status ? ' | ' + status : ''));
    }
  }
  if (completed.length) {
    lines.push('', '✅ کارهای تکمیل‌شده');
    for (const item of completed.slice(0, 5)) {
      const title = messengerCleanText(item.title, 110) || 'کار تکمیل‌شده';
      const related = messengerCleanText(item.related_name, 70);
      lines.push('• ' + title + (related ? ' — ' + related : ''));
    }
  }
  if (pending.length) {
    lines.push('', '⏳ کارهای باز و پیگیری‌ها');
    for (const item of pending.slice(0, 5)) {
      const title = messengerCleanText(item.title, 110) || 'کار باز';
      const related = messengerCleanText(item.related_name, 70);
      const due = messengerCleanText(item.due_at, 32);
      lines.push('• ' + title + (related ? ' — ' + related : '') + (due ? ' | ' + due : ''));
    }
  }
  if (passes.length) {
    lines.push('', '🚧 در انتظار درب خروج');
    for (const item of passes.slice(0, 5)) {
      const title = messengerCleanText(item.display_name, 90) || messengerCleanText(item.bill_of_lading_no, 50) || 'محموله';
      const client = messengerCleanText(item.client_name, 70);
      lines.push('• ' + title + (client ? ' — ' + client : ''));
    }
  }
  if (changes.length) {
    lines.push('', '🕘 تغییرات ثبت‌شده');
    for (const item of changes.slice(0, 6)) {
      const title = messengerCleanText(item.shipment_name, 90) || 'پرونده';
      const detail = messengerCleanText(item.description, 120) ||
        [item.previous_stage, item.current_stage].filter(Boolean).map(String).join(' ← ');
      lines.push('• ' + title + (detail ? ': ' + detail : ''));
    }
  }
  if (lines.length <= 15) lines.push('', 'در بازه گزارش فعالیت ثبت‌شده دیگری وجود نداشت.');
  return lines.join('\n').slice(0, 3900);
};

async function buildMessengerDailySnapshot(
  db: MessengerDatabase,
  organizationId: string,
  reportDate: string,
  start: string,
  end: string,
): Promise<Record<string, unknown>> {
  const now = new Date().toISOString();
  const counts = await db.prepare(
    "SELECT " +
    "(SELECT COUNT(*) FROM shipments WHERE organization_id=?) AS total_shipments," +
    "(SELECT COUNT(*) FROM shipments WHERE organization_id=? AND updated_at>=? AND updated_at<?) AS shipments_updated," +
    "(SELECT COUNT(*) FROM cases WHERE organization_id=?) AS total_cases," +
    "(SELECT COUNT(*) FROM cases WHERE organization_id=? AND created_at>=? AND created_at<?) AS cases_created," +
    "(SELECT COUNT(*) FROM customs_declarations WHERE organization_id=? AND created_at>=? AND created_at<?) AS declarations_created," +
    "(SELECT COUNT(*) FROM shipments WHERE organization_id=? AND ship_passed IS NOT 1 AND COALESCE(current_status,'')<>'cancelled') AS ship_pass_pending," +
    "(SELECT COUNT(*) FROM operational_reminders WHERE organization_id=? AND status='open' AND deleted_at IS NULL) AS open_reminders," +
    "(SELECT COUNT(*) FROM operational_reminders WHERE organization_id=? AND status='open' AND deleted_at IS NULL AND due_at IS NOT NULL AND due_at<?) AS overdue_reminders," +
    "(SELECT COUNT(*) FROM operational_reminders WHERE organization_id=? AND status IN ('done','completed') AND deleted_at IS NULL AND completed_at>=? AND completed_at<?) AS completed_work_count",
  ).bind(
    organizationId,
    organizationId, start, end,
    organizationId,
    organizationId, start, end,
    organizationId, start, end,
    organizationId,
    organizationId,
    organizationId, now,
    organizationId, start, end,
  ).first<Record<string, unknown>>() || {};
  const latest = await db.prepare(
    "SELECT COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),'محموله') AS display_name," +
    "s.bill_of_lading_no,s.current_status,s.current_location,s.eta_destination,s.updated_at," +
    "c.case_number,c.cargo_description,cl.name AS client_name " +
    "FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id " +
    "WHERE s.organization_id=? AND s.updated_at>=? AND s.updated_at<? ORDER BY s.updated_at DESC,s.id LIMIT 8",
  ).bind(organizationId, start, end).all<Record<string, unknown>>();
  const completed = await db.prepare(
    "SELECT r.title,r.description,r.completed_at,r.priority," +
    "COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),NULLIF(TRIM(c.display_name),''),NULLIF(TRIM(c.case_number),'')) AS related_name," +
    "cl.name AS client_name FROM operational_reminders r " +
    "LEFT JOIN shipments s ON s.id=r.shipment_id AND s.organization_id=r.organization_id " +
    "LEFT JOIN cases c ON c.id=COALESCE(r.case_id,s.case_id) AND c.organization_id=r.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=r.organization_id " +
    "WHERE r.organization_id=? AND r.deleted_at IS NULL AND r.status IN ('done','completed') " +
    "AND r.completed_at>=? AND r.completed_at<? ORDER BY r.completed_at DESC LIMIT 8",
  ).bind(organizationId, start, end).all<Record<string, unknown>>();
  const pending = await db.prepare(
    "SELECT r.title,r.description,r.due_at,r.priority,r.status," +
    "COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),NULLIF(TRIM(c.display_name),''),NULLIF(TRIM(c.case_number),'')) AS related_name," +
    "cl.name AS client_name FROM operational_reminders r " +
    "LEFT JOIN shipments s ON s.id=r.shipment_id AND s.organization_id=r.organization_id " +
    "LEFT JOIN cases c ON c.id=COALESCE(r.case_id,s.case_id) AND c.organization_id=r.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=r.organization_id " +
    "WHERE r.organization_id=? AND r.deleted_at IS NULL AND r.status NOT IN ('done','completed','cancelled','dismissed') " +
    "ORDER BY CASE WHEN r.due_at IS NOT NULL AND r.due_at<? THEN 0 ELSE 1 END," +
    "CASE r.priority WHEN 'urgent' THEN 0 WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END," +
    "r.due_at ASC LIMIT 8",
  ).bind(organizationId, now).all<Record<string, unknown>>();
  const passes = await db.prepare(
    "SELECT COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),'محموله') AS display_name," +
    "s.bill_of_lading_no,s.current_status,s.updated_at,c.case_number,cl.name AS client_name " +
    "FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id " +
    "WHERE s.organization_id=? AND s.ship_passed IS NOT 1 AND COALESCE(s.current_status,'')<>'cancelled' " +
    "ORDER BY s.updated_at DESC,s.id LIMIT 8",
  ).bind(organizationId).all<Record<string, unknown>>();
  const tracking = await db.prepare(
    "SELECT e.created_at AS occurred_at,'tracking' AS change_type," +
    "COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),'محموله') AS shipment_name," +
    "cl.name AS client_name,s.bill_of_lading_no,e.notes AS description,e.location AS current_location," +
    "s.current_status,NULL AS previous_stage,NULL AS current_stage,e.event_code " +
    "FROM shipment_tracking_events e JOIN shipments s ON s.id=e.shipment_id AND s.organization_id=e.organization_id " +
    "LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=e.organization_id " +
    "WHERE e.organization_id=? AND e.created_at>=? AND e.created_at<? ORDER BY e.created_at DESC LIMIT 8",
  ).bind(organizationId, start, end).all<Record<string, unknown>>();
  const workflow = await db.prepare(
    "SELECT w.created_at AS occurred_at,'workflow' AS change_type," +
    "COALESCE(NULLIF(TRIM(s.display_name),''),NULLIF(TRIM(s.bill_of_lading_no),''),NULLIF(TRIM(c.display_name),''),NULLIF(TRIM(c.case_number),''),'اظهار گمرکی') AS shipment_name," +
    "cl.name AS client_name,s.bill_of_lading_no,NULL AS description,NULL AS current_location,NULL AS current_status," +
    "w.previous_stage,w.current_stage,w.event_type AS event_code " +
    "FROM customs_declaration_workflow_events w LEFT JOIN customs_declarations d ON d.id=w.declaration_id AND d.organization_id=w.organization_id " +
    "LEFT JOIN shipments s ON s.id=d.shipment_id AND s.organization_id=d.organization_id " +
    "LEFT JOIN cases c ON c.id=COALESCE(d.case_id,s.case_id) AND c.organization_id=w.organization_id " +
    "LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=w.organization_id " +
    "WHERE w.organization_id=? AND w.created_at>=? AND w.created_at<? ORDER BY w.created_at DESC LIMIT 8",
  ).bind(organizationId, start, end).all<Record<string, unknown>>();
  const recent = [...tracking.results, ...workflow.results]
    .sort((left, right) => String(right.occurred_at || '').localeCompare(String(left.occurred_at || '')))
    .slice(0, 10);
  return {
    report_date: reportDate,
    timezone: 'Asia/Tehran',
    ...counts,
    latest_shipments: latest.results,
    completed_work: completed.results,
    pending_work: pending.results,
    pending_ship_passes: passes.results,
    recent_changes: recent,
  };
}

async function claimMessengerReport(
  db: MessengerDatabase,
  chat: MessengerReportChat,
  reportDate: string,
  mode: 'scheduled' | 'retry',
): Promise<{ claimed: boolean; snapshot: Record<string, unknown> | null }> {
  const existing = await db.prepare(
    'SELECT id,status,attempt_count,report_snapshot,updated_at FROM messenger_worker_report_runs ' +
    'WHERE messenger_chat_id=? AND report_date=? LIMIT 1',
  ).bind(chat.id, reportDate).first<Record<string, unknown>>();
  if (mode === 'retry' && !existing) return { claimed: false, snapshot: null };
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const result = await db.prepare(
    "INSERT INTO messenger_worker_report_runs " +
    "(id,organization_id,messenger_chat_id,connection_id,report_date,status,attempt_count,report_snapshot,created_at,updated_at) " +
    "VALUES (?,?,?,?,?,'sending',1,'{}',?,?) " +
    "ON CONFLICT(messenger_chat_id,report_date) DO UPDATE SET status='sending'," +
    "attempt_count=messenger_worker_report_runs.attempt_count+1,error_code=NULL,updated_at=excluded.updated_at " +
    "WHERE (messenger_worker_report_runs.status='failed' OR " +
    "(messenger_worker_report_runs.status='sending' AND messenger_worker_report_runs.updated_at<?)) " +
    "AND messenger_worker_report_runs.attempt_count<12",
  ).bind(crypto.randomUUID(), chat.organization_id, chat.id, chat.connection_id, reportDate, now, now, staleBefore).run();
  if (!Number(result.meta?.changes || 0)) return { claimed: false, snapshot: null };
  let snapshot: Record<string, unknown> | null = null;
  if (existing?.report_snapshot) {
    try { snapshot = JSON.parse(String(existing.report_snapshot)) as Record<string, unknown>; } catch { snapshot = null; }
  }
  return { claimed: true, snapshot };
}

async function processMessengerDailyReports(
  db: MessengerDatabase,
  env: MessengerWorkerEnv,
  mode: 'scheduled' | 'retry',
): Promise<void> {
  const window = tehranReportWindow();
  const chats = await db.prepare(
    "SELECT ch.id,ch.organization_id,ch.connection_id,ch.external_chat_id " +
    "FROM messenger_worker_chats ch JOIN messenger_worker_connections conn " +
    "ON conn.id=ch.connection_id AND conn.organization_id=ch.organization_id " +
    "WHERE ch.purpose='daily_report' AND ch.enabled=1 AND conn.enabled=1 " +
    "ORDER BY ch.created_at,ch.id LIMIT 50",
  ).all<MessengerReportChat>();
  for (const chat of chats.results) {
    const claimed = await claimMessengerReport(db, chat, window.reportDate, mode);
    if (!claimed.claimed) continue;
    try {
      const connection = await readMessengerConnection(db, chat.connection_id, true);
      if (!connection || connection.organization_id !== chat.organization_id) throw new Error('CONNECTION_NOT_FOUND');
      const token = await readMessengerToken(env, connection, 'access');
      const snapshot = claimed.snapshot && Object.keys(claimed.snapshot).length
        ? claimed.snapshot
        : await buildMessengerDailySnapshot(db, chat.organization_id, window.reportDate, window.start, window.end);
      if (!claimed.snapshot || !Object.keys(claimed.snapshot).length) {
        await db.prepare(
          "UPDATE messenger_worker_report_runs SET report_snapshot=?,updated_at=? WHERE messenger_chat_id=? AND report_date=? AND status='sending'",
        ).bind(JSON.stringify(snapshot), new Date().toISOString(), chat.id, window.reportDate).run();
      }
      const result = await messengerProvider(token, connection.platform, 'sendMessage', {
        chat_id: chat.external_chat_id,
        text: reportText(snapshot),
        disable_web_page_preview: true,
      });
      const providerResult = result.result && typeof result.result === 'object' ? result.result as Record<string, unknown> : {};
      await db.prepare(
        "UPDATE messenger_worker_report_runs SET status='sent',external_message_id=?,error_code=NULL,sent_at=?,updated_at=? " +
        "WHERE messenger_chat_id=? AND report_date=? AND status='sending'",
      ).bind(
        String(providerResult.message_id || ''), new Date().toISOString(), new Date().toISOString(),
        chat.id, window.reportDate,
      ).run();
    } catch (error) {
      const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 96) : 'DAILY_REPORT_FAILED';
      await db.prepare(
        "UPDATE messenger_worker_report_runs SET status='failed',error_code=?,updated_at=? " +
        "WHERE messenger_chat_id=? AND report_date=? AND status='sending'",
      ).bind(code, new Date().toISOString(), chat.id, window.reportDate).run();
    }
  }
}

export async function processMessengerDeliveryOutbox(db: MessengerDatabase, env: MessengerWorkerEnv, onlyMessageId?: string): Promise<void> {
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const rows = await db.prepare(
    "SELECT id,organization_id,connection_id,messenger_chat_id,chat_message_id,external_chat_id,attempt_count,status " +
    "FROM messenger_worker_delivery_outbox WHERE attempt_count<12 AND " +
    "((status IN ('queued','failed') AND next_attempt_at<=?) OR (status='sending' AND updated_at<?)) " +
    "AND (? IS NULL OR chat_message_id=?) ORDER BY created_at,id LIMIT 50",
  ).bind(now, staleBefore, onlyMessageId || null, onlyMessageId || null).all<MessengerOutboxRow>();
  for (const row of rows.results) {
    const claim = await db.prepare(
      "UPDATE messenger_worker_delivery_outbox SET status='sending',attempt_count=attempt_count+1," +
      "last_error_code=CASE WHEN status='sending' THEN 'STALE_DELIVERY_RECOVERED' ELSE NULL END,updated_at=? " +
      "WHERE id=? AND attempt_count<12 AND ((status IN ('queued','failed') AND next_attempt_at<=?) OR (status='sending' AND updated_at<?)) " +
      "AND (? IS NULL OR chat_message_id=?)",
    ).bind(now, row.id, now, staleBefore, onlyMessageId || null, onlyMessageId || null).run();
    if (!Number(claim.meta?.changes || 0)) continue;
    try {
      const message = await db.prepare(
        'SELECT body,message_type FROM chat_v2_messages WHERE id=? AND organization_id=? ' +
        'UNION ALL SELECT body,message_type FROM chat_messages WHERE id=? AND organization_id=? LIMIT 1',
      ).bind(row.chat_message_id, row.organization_id, row.chat_message_id, row.organization_id)
        .first<{ body: string | null; message_type: string }>();
      if (!message || message.message_type !== 'text' || !message.body) {
        await db.prepare(
          "UPDATE messenger_worker_delivery_outbox SET status='skipped',last_error_code='MESSAGE_NOT_TEXT_OR_MISSING',updated_at=? WHERE id=? AND status='sending'",
        ).bind(new Date().toISOString(), row.id).run();
        continue;
      }
      const connection = await readMessengerConnection(db, row.connection_id, true);
      if (!connection || connection.organization_id !== row.organization_id) throw new Error('CONNECTION_NOT_FOUND');
      const token = await readMessengerToken(env, connection, 'access');
      const sent = await messengerProvider(token, connection.platform, 'sendMessage', {
        chat_id: row.external_chat_id,
        text: message.body.slice(0, 4000),
        disable_web_page_preview: true,
      });
      const providerResult = sent.result && typeof sent.result === 'object' ? sent.result as Record<string, unknown> : {};
      await db.prepare(
        "UPDATE messenger_worker_delivery_outbox SET status='sent',external_message_id=?,last_error_code=NULL,sent_at=?,updated_at=? WHERE id=? AND status='sending'",
      ).bind(String(providerResult.message_id || ''), new Date().toISOString(), new Date().toISOString(), row.id).run();
    } catch (error) {
      const attempt = Number(row.attempt_count || 0) + 1;
      const delayMinutes = Math.min(60, Math.max(1, 2 ** Math.min(attempt, 6)));
      const next = new Date(Date.now() + delayMinutes * 60 * 1000).toISOString();
      const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 96) : 'DELIVERY_FAILED';
      await db.prepare(
        "UPDATE messenger_worker_delivery_outbox SET status='failed',last_error_code=?,next_attempt_at=?,updated_at=? WHERE id=? AND status='sending'",
      ).bind(code, next, new Date().toISOString(), row.id).run();
    }
  }
}

type MessengerShipmentReportChat = {
  id: string; organization_id: string; connection_id: string; external_chat_id: string; shipment_id: string | null;
};

async function claimMessengerShipmentReport(
  db: MessengerDatabase, chat: MessengerShipmentReportChat, shipmentId: string, reportDate: string,
  mode: 'scheduled' | 'retry',
): Promise<boolean> {
  const existing = await db.prepare(
    'SELECT status FROM messenger_worker_shipment_report_runs WHERE messenger_chat_id=? AND shipment_id=? AND report_date=? LIMIT 1',
  ).bind(chat.id, shipmentId, reportDate).first<{ status: string }>();
  if (mode === 'retry' && !existing) return false;
  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const result = await db.prepare(
    "INSERT INTO messenger_worker_shipment_report_runs " +
    "(id,organization_id,messenger_chat_id,connection_id,shipment_id,report_date,status,attempt_count,report_snapshot,created_at,updated_at) " +
    "VALUES (?,?,?,?,?,?,'sending',1,'{}',?,?) " +
    "ON CONFLICT(messenger_chat_id,shipment_id,report_date) DO UPDATE SET status='sending'," +
    "attempt_count=messenger_worker_shipment_report_runs.attempt_count+1,error_code=NULL,updated_at=excluded.updated_at " +
    "WHERE (messenger_worker_shipment_report_runs.status='failed' OR " +
    "(messenger_worker_shipment_report_runs.status='sending' AND messenger_worker_shipment_report_runs.updated_at<?)) " +
    "AND messenger_worker_shipment_report_runs.attempt_count<12",
  ).bind(crypto.randomUUID(),chat.organization_id,chat.id,chat.connection_id,shipmentId,reportDate,now,now,staleBefore).run();
  return Number(result.meta?.changes || 0) > 0;
}

export async function processMessengerShipmentReports(
  db: MessengerDatabase, env: MessengerWorkerEnv, mode: 'scheduled' | 'retry',
): Promise<void> {
  const window = tehranReportWindow();
  const chats = await db.prepare(
    "SELECT ch.id,ch.organization_id,ch.connection_id,ch.external_chat_id,ch.shipment_id " +
    "FROM messenger_worker_chats ch JOIN messenger_worker_connections conn " +
    "ON conn.id=ch.connection_id AND conn.organization_id=ch.organization_id " +
    "WHERE ch.purpose='daily_report' AND ch.shipment_report_enabled=1 AND ch.enabled=1 AND conn.enabled=1 " +
    "ORDER BY ch.created_at,ch.id LIMIT 50",
  ).all<MessengerShipmentReportChat>();
  for (const chat of chats.results) {
    const shipmentRows = chat.shipment_id
      ? await db.prepare('SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(chat.shipment_id,chat.organization_id).all<{id:string}>()
      : await db.prepare("SELECT id FROM shipments WHERE organization_id=? AND COALESCE(current_status,'')<>'cancelled' ORDER BY updated_at DESC,id LIMIT 50").bind(chat.organization_id).all<{id:string}>();
    for (const shipment of shipmentRows.results) {
      const claimed = await claimMessengerShipmentReport(db,chat,shipment.id,window.today,mode);
      if (!claimed) continue;
      const now = new Date().toISOString();
      try {
        const connection = await readMessengerConnection(db,chat.connection_id,true);
        if (!connection || connection.organization_id !== chat.organization_id) throw new Error('CONNECTION_NOT_FOUND');
        const token = await readMessengerToken(env,connection,'access');
        const data = await buildShipmentReportData(db as unknown as ShipmentReportDatabase,chat.organization_id,shipment.id);
        if (!data) {
          await db.prepare("UPDATE messenger_worker_shipment_report_runs SET status='skipped',error_code='SHIPMENT_NOT_FOUND',updated_at=? WHERE messenger_chat_id=? AND shipment_id=? AND report_date=? AND status='sending'")
            .bind(now,chat.id,shipment.id,window.today).run();
          continue;
        }
        const messageText = formatShipmentReport(data);
        const snapshot = { report_date:window.today, report_text:messageText };
        await db.prepare("UPDATE messenger_worker_shipment_report_runs SET report_snapshot=?,updated_at=? WHERE messenger_chat_id=? AND shipment_id=? AND report_date=? AND status='sending'")
          .bind(JSON.stringify(snapshot),now,chat.id,shipment.id,window.today).run();
        const result = await messengerProvider(token,connection.platform,'sendMessage',{
          chat_id:chat.external_chat_id,text:messageText,disable_web_page_preview:true,
        });
        const providerResult = result.result && typeof result.result === 'object' ? result.result as Record<string,unknown> : {};
        const externalMessageId = String(providerResult.message_id || '');
        const sentAt = new Date().toISOString();
        await db.prepare("UPDATE messenger_worker_shipment_report_runs SET status='sent',external_message_id=?,error_code=NULL,sent_at=?,updated_at=? WHERE messenger_chat_id=? AND shipment_id=? AND report_date=? AND status='sending'")
          .bind(externalMessageId,sentAt,sentAt,chat.id,shipment.id,window.today).run();
        if (externalMessageId) {
          try {
            await db.prepare(
              'INSERT OR IGNORE INTO messenger_worker_messages ' +
              '(id,organization_id,connection_id,external_chat_id,direction,message_type,external_message_id,sender_name,text_body,status,payload_summary,created_at,sent_at) ' +
              'VALUES (?,?,?,? ,\'outbound\',\'text\',?,\'Customs OS\',?,\'sent\',?,?,?)',
            ).bind(crypto.randomUUID(),chat.organization_id,chat.connection_id,chat.external_chat_id,externalMessageId,messageText,
              messengerJsonSummary({source:'shipment_report',shipmentId:shipment.id,reportDate:window.today}),sentAt,sentAt).run();
          } catch { /* delivery state is already committed in the dedicated run table */ }
        }
      } catch (error) {
        const code = error instanceof Error ? error.message.replace(/[^A-Za-z0-9_.:-]/g,'_').slice(0,96) : 'SHIPMENT_REPORT_FAILED';
        await db.prepare("UPDATE messenger_worker_shipment_report_runs SET status='failed',error_code=?,updated_at=? WHERE messenger_chat_id=? AND shipment_id=? AND report_date=? AND status='sending'")
          .bind(code,new Date().toISOString(),chat.id,shipment.id,window.today).run();
      }
    }
  }
}

export async function processMessengerWorkerScheduled(
  db: MessengerDatabase,
  env: MessengerWorkerEnv,
  cron: string,
): Promise<void> {
  if (env.MESSENGER_PORT_ENABLED !== 'true') return;
  if (cron === '* * * * *' && env.CRON_MESSENGER_OUTBOX_ENABLED === 'true') {
    await processMessengerDeliveryOutbox(db, env);
  }
  if ((cron === '0 15 * * *' || cron === '*/15 * * * *') &&
      env.CRON_MESSENGER_DAILY_REPORT_ENABLED === 'true') {
    await processMessengerDailyReports(db, env, cron === '0 15 * * *' ? 'scheduled' : 'retry');
  }
  if ((cron === '30 11 * * *' || cron === '*/15 * * * *') &&
      env.CRON_MESSENGER_SHIPMENT_REPORT_ENABLED === 'true') {
    await processMessengerShipmentReports(db, env, cron === '30 11 * * *' ? 'scheduled' : 'retry');
  }
  if (cron === '*/15 * * * *') {
    await processShipmentReportSchedules(db as unknown as ShipmentReportAutomationDatabase, env);
  }
}
