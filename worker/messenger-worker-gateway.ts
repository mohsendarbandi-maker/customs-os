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
interface MessengerWorkerEnv {
  MESSENGER_PORT_ENABLED?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  BALE_BOT_TOKEN?: string;
  BALE_WEBHOOK_SECRET?: string;
  [key: string]: unknown;
}
type MessengerPlatform = 'telegram' | 'bale';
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
const messengerSecretSuffix = (connectionId: string) => connectionId.replace(/-/g, '_').toUpperCase();

export function resolveMessengerSecret(
  env: MessengerWorkerEnv,
  platform: MessengerPlatform,
  connectionId: string,
  kind: 'access' | 'webhook',
  configuredName?: string,
): string | null {
  const suffix = messengerSecretSuffix(connectionId);
  const generatedName = 'MESSENGER_' + platform.toUpperCase() + '_' + (kind === 'access' ? 'ACCESS_' : 'WEBHOOK_') + suffix;
  const fallbackName = platform === 'telegram'
    ? (kind === 'access' ? 'TELEGRAM_BOT_TOKEN' : 'TELEGRAM_WEBHOOK_SECRET')
    : (kind === 'access' ? 'BALE_BOT_TOKEN' : 'BALE_WEBHOOK_SECRET');
  const expectedPrefix = 'MESSENGER_' + platform.toUpperCase() + '_' + (kind === 'access' ? 'ACCESS_' : 'WEBHOOK_');
  const configuredBinding = configuredName && configuredName.startsWith(expectedPrefix) && /^[A-Z0-9_]+$/.test(configuredName)
    ? configuredName
    : undefined;
  const candidates = [configuredBinding, generatedName, fallbackName].filter((name): name is string => Boolean(name));
  for (const name of candidates) {
    const value = Reflect.get(env, name);
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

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
  const value = resolveMessengerSecret(
    env,
    connection.platform,
    connection.id,
    kind,
    kind === 'access' ? connection.access_secret_name : connection.webhook_secret_name,
  );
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
    'SELECT id FROM messenger_worker_chats WHERE connection_id=? AND external_chat_id=?',
  ).bind(connection.id, chatId).first<{ id: string }>();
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
    if (path === '/api/messenger/health' && request.method === 'GET') {
      return messengerJson({ ok: true, port: 'cloudflare-d1', platforms: ['telegram', 'bale'] });
    }
    if (path === '/api/messenger/connections' && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,organization_id,platform,external_account_id,display_name,enabled,created_at,updated_at ' +
        'FROM messenger_worker_connections WHERE organization_id=? ORDER BY created_at DESC',
      ).bind(profile.organization_id).all();
      return messengerJson({ ok: true, connections: rows.results });
    }
    if (path === '/api/messenger/connections' && request.method === 'POST') {
      return messengerJson({
        ok: false,
        error: 'WORKER_SECRET_BINDINGS_REQUIRED',
        message: 'Create the per-connection Worker secrets first, then add the connection metadata through the approved D1 setup procedure.',
      }, 409);
    }
    if (path === '/api/messenger/chats' && request.method === 'GET') {
      const rows = await db.prepare(
        'SELECT id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,conversation_id,client_id,enabled,created_at ' +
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
      if (!isMessengerUuid(connectionId) || !externalChatId ||
          !['inbox','file_archive','daily_report','shipment_notifications','shipment'].includes(purpose) ||
          !['private','group','channel','business','unknown'].includes(chatType)) {
        return messengerFail('INVALID_CHAT_INPUT', 422);
      }
      const connection = await db.prepare(
        'SELECT id FROM messenger_worker_connections WHERE id=? AND organization_id=?',
      ).bind(connectionId, profile.organization_id).first<{ id: string }>();
      if (!connection) return messengerFail('CONNECTION_NOT_FOUND', 404);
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
        '(id,organization_id,connection_id,external_chat_id,chat_type,purpose,display_name,conversation_id,enabled,created_at,updated_at) ' +
        'VALUES (?,?,?,?,?,?,?,?,1,?,?) ' +
        'ON CONFLICT(connection_id,external_chat_id) DO UPDATE SET chat_type=excluded.chat_type,purpose=excluded.purpose,' +
        'display_name=excluded.display_name,conversation_id=excluded.conversation_id,enabled=1,updated_at=excluded.updated_at',
      ).bind(id, profile.organization_id, connectionId, externalChatId, chatType, purpose, displayName, conversationId, now, now).run();
      const saved = await db.prepare(
        'SELECT id,connection_id,external_chat_id,chat_type,purpose,display_name,shipment_id,conversation_id,client_id,enabled ' +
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
      const token = await readMessengerToken(env, connection, 'access');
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
