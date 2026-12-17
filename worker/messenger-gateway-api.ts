interface MessengerD1Statement {
  bind(...values: unknown[]): MessengerD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface MessengerD1Database {
  prepare(sql: string): MessengerD1Statement;
}

export type MessengerPlatform = 'telegram' | 'bale';
export type MessengerProfile = { id: string; organization_id: string; role: string; is_active: boolean };
export interface MessengerEnv {
  CUSTOMS_AUTH_DB?: MessengerD1Database;
  TELEGRAM_BOT_TOKEN?: string;
  BALE_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  BALE_WEBHOOK_SECRET?: string;
  MESSENGER_PORT_ENABLED?: string;
  MESSENGER_TELEGRAM_ENABLED?: string;
  MESSENGER_BALE_ENABLED?: string;
}
const CHANNELS: Record<MessengerPlatform, string> = {
  telegram: '00000000-0000-4000-8000-000000000001',
  bale: '00000000-0000-4000-8000-000000000002',
};
const noStore = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: noStore });
const err = (code: string, status = 400) => json({ ok: false, error: code }, status);
const now = () => new Date().toISOString();
const isEnabled = (env: MessengerEnv) => env.MESSENGER_PORT_ENABLED === 'true';
const isPlatformEnabled = (env: MessengerEnv, p: MessengerPlatform) =>
  isEnabled(env) && (p === 'telegram'
    ? env.MESSENGER_TELEGRAM_ENABLED === 'true'
    : env.MESSENGER_BALE_ENABLED === 'true');
async function telegramWebhookSecret(env: MessengerEnv) {
  if (env.TELEGRAM_WEBHOOK_SECRET) return env.TELEGRAM_WEBHOOK_SECRET;
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return '';
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(token),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('customs-os:telegram-webhook:v1'));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
const platformToken = (env: MessengerEnv, p: MessengerPlatform) => p === 'telegram' ? env.TELEGRAM_BOT_TOKEN : env.BALE_BOT_TOKEN;
const platformSecret = (env: MessengerEnv, p: MessengerPlatform) => p === 'telegram' ? env.TELEGRAM_WEBHOOK_SECRET : env.BALE_WEBHOOK_SECRET;
const apiBase = (p: MessengerPlatform, token: string) => (p === 'telegram' ? 'https://api.telegram.org/bot' : 'https://tapi.bale.ai/bot') + token + '/';
const clean = (v: unknown, max = 4000) => Array.from(String(v ?? '')).filter((ch) => { const code = ch.charCodeAt(0); return code >= 32 && code !== 127; }).join('').slice(0, max);
const constantTimeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};
const readJson = async (request: Request, max = 1024 * 1024) => {
  const claimed = Number(request.headers.get('content-length') || 0);
  if (claimed > max) throw new Error('BODY_TOO_LARGE');
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > max) throw new Error('BODY_TOO_LARGE');
  const value = raw ? JSON.parse(raw) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_JSON');
  return value as Record<string, any>;
};
const id = () => crypto.randomUUID();
const attachment = (m: Record<string, any>) => {
  for (const key of ['document', 'video', 'audio', 'voice', 'animation', 'video_note', 'photo']) {
    const value = m[key];
    const file = Array.isArray(value) ? value[value.length - 1] : value;
    if (file?.file_id) return {
      provider_file_id: clean(file.file_id, 1024),
      file_unique_id: clean(file.file_unique_id, 256),
      file_name: clean(file.file_name || file.file_name || (key === 'photo' ? 'photo' : key), 180),
      mime_type: clean(file.mime_type || 'application/octet-stream', 120),
      size_bytes: Number.isSafeInteger(file.file_size) ? file.file_size : null,
      media_type: key,
    };
  }
  return null;
};
async function ensureChannel(db: MessengerD1Database, platform: MessengerPlatform, org: string) {
  await db.prepare('INSERT OR IGNORE INTO messenger_channels (id, organization_id, platform, enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
    .bind(CHANNELS[platform], org, platform, now(), now()).run();
}
async function providerCall(platform: MessengerPlatform, token: string, method: string, payload: Record<string, unknown>) {
  const response = await fetch(apiBase(platform, token) + method, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  const body = await response.json().catch(() => null) as { ok?: boolean; description?: string; result?: { message_id?: number } } | null;
  if (!response.ok || !body?.ok) throw new Error('PROVIDER_' + response.status + '_' + clean(body?.description || 'request_failed', 80));
  return body.result;
}
export async function handleMessengerWebhook(request: Request, env: MessengerEnv, url: URL): Promise<Response> {
  if (!isEnabled(env)) return err('MESSENGER_PORT_DISABLED', 404);
  if (!env.CUSTOMS_AUTH_DB) return err('MESSENGER_D1_NOT_CONFIGURED', 503);
  const match = url.pathname.match(/^\/webhooks\/messenger\/(telegram|bale)\/([0-9a-f-]{36})(?:\/([A-Za-z0-9_-]+))?$/i);
  if (!match) return err('WEBHOOK_NOT_FOUND', 404);
  const platform = match[1].toLowerCase() as MessengerPlatform;
  if (match[2] !== CHANNELS[platform]) return err('CONNECTION_NOT_FOUND', 404);
  if (!isPlatformEnabled(env, platform)) return err('MESSENGER_PLATFORM_DISABLED', 404);
  const secret = platform === 'telegram' ? await telegramWebhookSecret(env) : platformSecret(env, platform);
  if (!secret) return err('WEBHOOK_NOT_CONFIGURED', 503);
  if (platform === 'telegram') {
    if (!constantTimeEqual(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', secret)) return err('WEBHOOK_AUTH_FAILED', 401);
  } else if (!match[3] || !constantTimeEqual(match[3], secret)) return err('WEBHOOK_AUTH_FAILED', 401);
  if (request.method !== 'POST') return err('METHOD_NOT_ALLOWED', 405);
  let body: Record<string, any>;
  try { body = await readJson(request); } catch (e) { return err(e instanceof Error ? e.message : 'INVALID_JSON', 400); }
  const updateId = clean(body.update_id ?? body.updateId, 120);
  if (!updateId) return err('EVENT_ID_MISSING', 400);
  const db = env.CUSTOMS_AUTH_DB;
  const channel = await db.prepare('SELECT organization_id, enabled FROM messenger_channels WHERE id = ? AND platform = ?')
    .bind(CHANNELS[platform], platform).first<{ organization_id: string; enabled: number }>();
  if (!channel?.enabled) return err('CHANNEL_NOT_CONFIGURED', 503);
  const message = body.message || body.channel_post || body.edited_message || body.edited_channel_post || body.callback_query?.message;
  if (!message?.chat?.id) {
    await db.prepare('INSERT OR IGNORE INTO messenger_webhook_events (id, platform, provider_event_id, payload_json, status, received_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id(), platform, updateId, JSON.stringify(body), 'ignored', now()).run();
    return json({ ok: true, ignored: true });
  }
  const chatId = clean(message.chat.id, 200);
  const messageId = clean(message.message_id, 120);
  const text = clean(message.text || message.caption || '', 4000);
  const sender = message.from || {};
  const senderName = clean([sender.first_name, sender.last_name].filter(Boolean).join(' ') || sender.username || sender.id || 'Unknown', 180);
  const media = attachment(message);
  const chatType = clean(message.chat.type || 'unknown', 32);
  const displayName = clean(message.chat.title || senderName || chatId, 120);
  const insert = await db.prepare(`INSERT OR IGNORE INTO messenger_inbox
    (id, organization_id, platform, channel_id, provider_update_id, provider_message_id, external_chat_id, chat_type, sender_id, sender_name, message_text, media_json, raw_json, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id(), channel.organization_id, platform, CHANNELS[platform], updateId, messageId, chatId,
      chatType, clean(sender.id || '', 120), senderName, text,
      media ? JSON.stringify(media) : null, JSON.stringify(body), now()).run();
  await db.prepare(`INSERT INTO messenger_chat_routes
    (id, organization_id, platform, external_chat_id, chat_type, display_name, purpose, conversation_id, enabled, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'inbox', NULL, 1, ?, ?)
    ON CONFLICT(organization_id, platform, external_chat_id) DO UPDATE SET
      chat_type=excluded.chat_type,
      display_name=COALESCE(excluded.display_name, messenger_chat_routes.display_name),
      updated_at=excluded.updated_at`)
    .bind(id(), channel.organization_id, platform, chatId, chatType, displayName, now(), now()).run();
  const route = await db.prepare('SELECT conversation_id, enabled FROM messenger_chat_routes WHERE organization_id = ? AND platform = ? AND external_chat_id = ?')
    .bind(channel.organization_id, platform, chatId).first<{ conversation_id: string | null; enabled: number }>();
  const bridgeBody = text || (media ? '📎 ' + clean(media.file_name || 'فایل دریافتی', 180) : '');
  if (route?.enabled && route.conversation_id && bridgeBody) {
    await db.prepare(`INSERT OR IGNORE INTO chat_v2_messages
      (id, organization_id, conversation_id, sender_id, client_uuid, message_type, body, delivery_status,
       external_platform, external_connection_id, external_chat_id, external_message_id,
       external_sender_id, external_sender_name, created_at, updated_at)
      VALUES (?, ?, ?, NULL, ?, 'text', ?, 'delivered', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id(), channel.organization_id, route.conversation_id, crypto.randomUUID(), clean(bridgeBody, 8000),
        platform, CHANNELS[platform], chatId, messageId, clean(sender.id || '', 120),
        senderName, now(), now()).run();
    await db.prepare('UPDATE chat_v2_conversations SET updated_at = ? WHERE id = ? AND organization_id = ? AND deleted_at IS NULL')
      .bind(now(), route.conversation_id, channel.organization_id).run();
  }
  if (media && (insert.meta?.changes || 0) > 0) {
    await db.prepare(`INSERT INTO messenger_file_archive
      (id, organization_id, platform, channel_id, external_chat_id, provider_message_id, provider_file_id, file_unique_id, file_name, mime_type, size_bytes, media_type, metadata_json, archived_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id(), channel.organization_id, platform, CHANNELS[platform], chatId, messageId,
        media.provider_file_id, media.file_unique_id, media.file_name, media.mime_type, media.size_bytes,
        media.media_type, JSON.stringify({ senderName, text }), now()).run();
  }
  return json({ ok: true, duplicate: (insert.meta?.changes || 0) === 0 });
}
export async function handleMessengerApi(request: Request, env: MessengerEnv, url: URL, profile: MessengerProfile): Promise<Response> {
  if (!isEnabled(env)) return err('MESSENGER_PORT_DISABLED', 404);
  const db = env.CUSTOMS_AUTH_DB;
  if (!db) return err('MESSENGER_D1_NOT_CONFIGURED', 503);
  if (!profile.is_active || !profile.organization_id) return err('FORBIDDEN', 403);
  const manager = profile.role === 'owner' || profile.role === 'admin';
  if (!manager) return err('MANAGER_REQUIRED', 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: noStore });
  if (url.pathname === '/api/messenger/health' && request.method === 'GET') {
    return json({ ok: true, mode: 'cloudflare-d1', platforms: (['telegram', 'bale'] as const).filter((p) => isPlatformEnabled(env, p)) });
  }
  if (url.pathname === '/api/messenger/setup' && request.method === 'POST') {
    const enabledPlatforms = (['telegram', 'bale'] as const).filter((p) => isPlatformEnabled(env, p));
    if (!enabledPlatforms.length) return err('NO_MESSENGER_PLATFORM_ENABLED', 503);
    const origin = new URL(request.url).origin;
    const webhooks: Record<string, string> = {};
    for (const platform of enabledPlatforms) {
      const token = platformToken(env, platform);
      if (!token) return err(platform.toUpperCase() + '_BOT_TOKEN_NOT_CONFIGURED', 503);
      await ensureChannel(db, platform, profile.organization_id);
      if (platform === 'telegram') {
        const secret = await telegramWebhookSecret(env);
        const webhook = origin + '/webhooks/messenger/telegram/' + CHANNELS.telegram;
        await providerCall(platform, token, 'setWebhook', {
          url: webhook,
          secret_token: secret,
          allowed_updates: ['message', 'channel_post', 'edited_message', 'edited_channel_post'],
        });
        webhooks.telegram = webhook;
      } else {
        const secret = platformSecret(env, platform) || '';
        if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) return err('BALE_WEBHOOK_SECRET_INVALID', 503);
        const webhook = origin + '/webhooks/messenger/bale/' + CHANNELS.bale + '/' + secret;
        await providerCall(platform, token, 'setWebhook', { url: webhook });
        webhooks.bale = webhook;
      }
    }
    return json({ ok: true, mode: 'cloudflare-d1', webhooks });
  }
  if (url.pathname === '/api/messenger/connections' && request.method === 'GET') {
    const rows = await db.prepare('SELECT id, organization_id, platform, enabled, created_at, updated_at FROM messenger_channels WHERE organization_id = ? ORDER BY platform')
      .bind(profile.organization_id).all<{ id: string; organization_id: string; platform: MessengerPlatform; enabled: number; created_at: string; updated_at: string }>();
    return json({ ok: true, connections: (rows.results || []).map((row) => ({
      id: row.id,
      platform: row.platform,
      display_name: row.platform === 'telegram' ? 'ربات تلگرام' : 'ربات بله',
      external_account_id: '',
      enabled: row.enabled === 1,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })) });
  }
  const connectionActionParts = url.pathname.startsWith('/api/messenger/connections/')
    ? url.pathname.slice('/api/messenger/connections/'.length).split('/')
    : [];
  const connectionTestId = connectionActionParts.length === 2 && connectionActionParts[1] === 'test' &&
    /^[0-9a-f-]{36}$/i.test(connectionActionParts[0]) ? connectionActionParts[0] : null;
  if (connectionTestId && request.method === 'POST') {
    const channel = await db.prepare('SELECT platform FROM messenger_channels WHERE id = ? AND organization_id = ? AND enabled = 1')
      .bind(connectionTestId, profile.organization_id).first<{ platform: MessengerPlatform }>();
    if (!channel || !isPlatformEnabled(env, channel.platform)) return err('CONNECTION_NOT_FOUND', 404);
    const token = platformToken(env, channel.platform);
    if (!token) return err('BOT_TOKEN_MISSING', 503);
    const account = await providerCall(channel.platform, token, 'getMe', {});
    return json({ ok: true, account: { id: String((account as any)?.id || ''), username: (account as any)?.username || null } });
  }
  const webhookRegistrationId = connectionActionParts.length === 2 && connectionActionParts[1] === 'register-webhook' &&
    /^[0-9a-f-]{36}$/i.test(connectionActionParts[0]) ? connectionActionParts[0] : null;
  if (webhookRegistrationId && request.method === 'POST') {
    const channel = await db.prepare('SELECT platform FROM messenger_channels WHERE id = ? AND organization_id = ? AND enabled = 1')
      .bind(webhookRegistrationId, profile.organization_id).first<{ platform: MessengerPlatform }>();
    if (!channel || !isPlatformEnabled(env, channel.platform)) return err('CONNECTION_NOT_FOUND', 404);
    const token = platformToken(env, channel.platform);
    if (!token) return err('BOT_TOKEN_MISSING', 503);
    let webhookUrl: string;
    if (channel.platform === 'telegram') {
      webhookUrl = new URL('/webhooks/messenger/telegram/' + CHANNELS.telegram, request.url).toString();
      await providerCall(channel.platform, token, 'setWebhook', {
        url: webhookUrl,
        secret_token: await telegramWebhookSecret(env),
        allowed_updates: ['message', 'channel_post', 'edited_message', 'edited_channel_post'],
      });
    } else {
      const secret = platformSecret(env, channel.platform) || '';
      if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) return err('BALE_WEBHOOK_SECRET_INVALID', 503);
      webhookUrl = new URL('/webhooks/messenger/bale/' + CHANNELS.bale + '/' + secret, request.url).toString();
      await providerCall(channel.platform, token, 'setWebhook', { url: webhookUrl });
    }
    return json({ ok: true, webhookUrl });
  }
  if (url.pathname === '/api/messenger/messages' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const inbound = await db.prepare(`SELECT id, channel_id AS connection_id, 'inbound' AS direction,
      CASE WHEN media_json IS NULL THEN 'text' ELSE 'file' END AS message_type,
      provider_message_id AS external_message_id, external_chat_id, 'received' AS status,
      json_object('text', message_text, 'media', media_json, 'sender', sender_name) AS payload_summary,
      received_at AS created_at, NULL AS file_asset_id
      FROM messenger_inbox WHERE organization_id = ? ORDER BY received_at DESC LIMIT ?`)
      .bind(profile.organization_id, limit).all<Record<string, any>>();
    const outbound = await db.prepare(`SELECT o.id, c.id AS connection_id, 'outbound' AS direction, 'text' AS message_type,
      o.provider_message_id AS external_message_id, o.external_chat_id, o.status,
      json_object('text', o.message_text, 'error', o.error_code) AS payload_summary,
      o.created_at, NULL AS file_asset_id
      FROM messenger_delivery_outbox o
      JOIN messenger_channels c ON c.organization_id = o.organization_id AND c.platform = o.platform
      WHERE o.organization_id = ? ORDER BY o.created_at DESC LIMIT ?`)
      .bind(profile.organization_id, limit).all<Record<string, any>>();
    const messages = [...(inbound.results || []), ...(outbound.results || [])]
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, limit);
    return json({ ok: true, messages });
  }
  if (url.pathname === '/api/messenger/inbox' && request.method === 'GET') {
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
    const rows = await db.prepare('SELECT id, platform, external_chat_id, chat_type, sender_id, sender_name, message_text, media_json, received_at FROM messenger_inbox WHERE organization_id = ? ORDER BY received_at DESC LIMIT ?')
      .bind(profile.organization_id, limit).all();
    return json({ ok: true, messages: rows.results || [] });
  }
  if (url.pathname === '/api/messenger/chats' && request.method === 'GET') {
    const rows = await db.prepare(`SELECT r.id, c.id AS connection_id, r.external_chat_id, r.chat_type, r.display_name,
      r.purpose, r.enabled, r.conversation_id, r.updated_at
      FROM messenger_chat_routes r
      JOIN messenger_channels c ON c.organization_id = r.organization_id AND c.platform = r.platform
      WHERE r.organization_id = ? ORDER BY r.updated_at DESC`)
      .bind(profile.organization_id).all();
    return json({ ok: true, chats: rows.results || [] });
  }
  if (url.pathname === '/api/messenger/chats' && request.method === 'POST') {
    let b: Record<string, any>;
    try { b = await readJson(request, 32 * 1024); } catch { return err('INVALID_JSON', 400); }
    const platform = b.platform as MessengerPlatform;
    if (!['telegram', 'bale'].includes(platform)) return err('INVALID_PLATFORM', 400);
    if (!isPlatformEnabled(env, platform)) return err('MESSENGER_PLATFORM_DISABLED', 404);
    const connectionId = clean(b.connectionId, 64);
    const channel = await db.prepare('SELECT platform FROM messenger_channels WHERE id = ? AND organization_id = ? AND enabled = 1')
      .bind(connectionId, profile.organization_id).first<{ platform: MessengerPlatform }>();
    if (!channel || !isPlatformEnabled(env, channel.platform)) return err('CONNECTION_NOT_FOUND', 404);
    const chat = clean(b.externalChatId, 200);
    const purpose = clean(b.purpose || 'inbox', 32);
    if (!chat || !['inbox', 'file_archive', 'daily_report', 'shipment_notifications', 'shipment'].includes(purpose)) return err('INVALID_CHAT', 400);
    const conversationId = clean(b.conversationId || '', 120) || null;
    if (conversationId) {
      const conversation = await db.prepare('SELECT id FROM chat_v2_conversations WHERE id = ? AND organization_id = ? AND deleted_at IS NULL')
        .bind(conversationId, profile.organization_id).first<{ id: string }>();
      const membership = await db.prepare('SELECT id FROM chat_v2_members WHERE conversation_id = ? AND organization_id = ? AND user_id = ? AND left_at IS NULL AND deleted_at IS NULL')
        .bind(conversationId, profile.organization_id, profile.id).first<{ id: string }>();
      if (!conversation || !membership) return err('CONVERSATION_ACCESS_DENIED', 403);
    }
    await db.prepare(`INSERT INTO messenger_chat_routes
      (id, organization_id, platform, external_chat_id, chat_type, display_name, purpose, conversation_id, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id, platform, external_chat_id) DO UPDATE SET
        chat_type=excluded.chat_type, display_name=excluded.display_name, purpose=excluded.purpose,
        conversation_id=excluded.conversation_id, enabled=excluded.enabled, updated_at=excluded.updated_at`)
      .bind(id(), profile.organization_id, channel.platform, chat, clean(b.chatType || 'unknown', 32),
        clean(b.displayName || chat, 120), purpose, conversationId,
        b.enabled === false ? 0 : 1, now(), now()).run();
    return json({ ok: true });
  }
  if (url.pathname === '/api/messenger/messages' && request.method === 'POST') {
    let b: Record<string, any>;
    try { b = await readJson(request, 32 * 1024); } catch { return err('INVALID_JSON', 400); }
    const connectionId = clean(b.connectionId, 64);
    const chat = clean(b.chatId, 200);
    const text = clean(b.text, 4000);
    if (!connectionId || !chat || !text.trim()) return err('INVALID_MESSAGE', 400);
    const channel = await db.prepare('SELECT platform FROM messenger_channels WHERE id = ? AND organization_id = ? AND enabled = 1')
      .bind(connectionId, profile.organization_id).first<{ platform: MessengerPlatform }>();
    if (!channel || !isPlatformEnabled(env, channel.platform)) return err('MESSENGER_PLATFORM_DISABLED', 404);
    const route = await db.prepare('SELECT id FROM messenger_chat_routes WHERE organization_id = ? AND platform = ? AND external_chat_id = ? AND enabled = 1')
      .bind(profile.organization_id, channel.platform, chat).first<{ id: string }>();
    if (!route) return err('CHAT_NOT_ALLOWED', 403);
    const messageId = id();
    await db.prepare(`INSERT INTO messenger_delivery_outbox (id, organization_id, platform, external_chat_id, message_text, status, attempts, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?)`)
      .bind(messageId, profile.organization_id, platform, chat, text, now(), now()).run();
    return json({ ok: true, queued: true, id: messageId }, 202);
  }
  if (url.pathname === '/api/messenger/files' && request.method === 'GET') {
    const rows = await db.prepare('SELECT id, platform, external_chat_id, provider_message_id, file_name, mime_type, size_bytes, media_type, archived_at FROM messenger_file_archive WHERE organization_id = ? ORDER BY archived_at DESC LIMIT 200')
      .bind(profile.organization_id).all();
    return json({ ok: true, files: rows.results || [] });
  }
  if (url.pathname === '/api/messenger/reports/daily' && request.method === 'POST') {
    await runDailyReport(db, env, profile.organization_id);
    return json({ ok: true, queued: true });
  }
  return err('ROUTE_NOT_FOUND', 404);
}
async function runOutbox(db: MessengerD1Database, env: MessengerEnv) {
  const rows = await db.prepare(`SELECT id, organization_id, platform, external_chat_id, message_text FROM messenger_delivery_outbox
    WHERE status IN ('pending','retry') AND attempts < 5 ORDER BY created_at LIMIT 25`).all<{
      id: string; organization_id: string; platform: MessengerPlatform; external_chat_id: string; message_text: string;
    }>();
  for (const row of rows.results || []) {
    if (!isPlatformEnabled(env, row.platform)) continue;
    const claimed = await db.prepare(`UPDATE messenger_delivery_outbox SET status='sending', attempts=attempts+1, updated_at=?
      WHERE id=? AND status IN ('pending','retry')`).bind(now(), row.id).run();
    if (!claimed.meta?.changes) continue;
    try {
      const token = platformToken(env, row.platform);
      if (!token) throw new Error('BOT_TOKEN_MISSING');
      const result = await providerCall(row.platform, token, 'sendMessage', { chat_id: row.external_chat_id, text: row.message_text, disable_web_page_preview: true });
      await db.prepare("UPDATE messenger_delivery_outbox SET status='sent', provider_message_id=?, error_code=NULL, updated_at=? WHERE id=?")
        .bind(String(result?.message_id || ''), now(), row.id).run();
    } catch (e) {
      const code = clean(e instanceof Error ? e.message : 'DELIVERY_FAILED', 120);
      await db.prepare("UPDATE messenger_delivery_outbox SET status=CASE WHEN attempts >= 5 THEN 'failed' ELSE 'retry' END, error_code=?, updated_at=? WHERE id=?")
        .bind(code, now(), row.id).run();
    }
  }
}
async function runDailyReport(db: MessengerD1Database, env: MessengerEnv, org?: string) {
  const destinations = await db.prepare(`SELECT organization_id, platform, external_chat_id FROM messenger_chat_routes
    WHERE purpose='daily_report' AND enabled=1 AND (? IS NULL OR organization_id=?)`).bind(org || null, org || null).all<{
      organization_id: string; platform: MessengerPlatform; external_chat_id: string;
    }>();
  const day = new Date().toISOString().slice(0, 10);
  for (const dest of destinations.results || []) {
    if (!isPlatformEnabled(env, dest.platform)) continue;
    const exists = await db.prepare('SELECT id FROM messenger_daily_reports WHERE organization_id=? AND platform=? AND external_chat_id=? AND report_date=?')
      .bind(dest.organization_id, dest.platform, dest.external_chat_id, day).first();
    if (exists) continue;
    const counts = await db.prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN media_json IS NOT NULL THEN 1 ELSE 0 END) AS files
      FROM messenger_inbox WHERE organization_id=? AND received_at >= ?`)
      .bind(dest.organization_id, day + 'T00:00:00.000Z').first<{ total: number; files: number }>();
    const message = 'گزارش روزانه پیام‌رسان‌ها\nپیام‌های دریافتی: ' + Number(counts?.total || 0) +
      '\nفایل‌های بایگانی‌شده: ' + Number(counts?.files || 0) + '\n— Customs OS';
    const reportId = id();
    await db.prepare("INSERT OR IGNORE INTO messenger_daily_reports (id, organization_id, platform, external_chat_id, report_date, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)")
      .bind(reportId, dest.organization_id, dest.platform, dest.external_chat_id, day, now()).run();
    try {
      const token = platformToken(env, dest.platform);
      if (!token) throw new Error('BOT_TOKEN_MISSING');
      const result = await providerCall(dest.platform, token, 'sendMessage', { chat_id: dest.external_chat_id, text: message });
      await db.prepare("UPDATE messenger_daily_reports SET status='sent', provider_message_id=?, sent_at=? WHERE id=?")
        .bind(String(result?.message_id || ''), now(), reportId).run();
    } catch (e) {
      await db.prepare("UPDATE messenger_daily_reports SET status='failed', error_code=? WHERE id=?")
        .bind(clean(e instanceof Error ? e.message : 'REPORT_FAILED', 120), reportId).run();
    }
  }
}
export async function runMessengerScheduled(env: MessengerEnv) {
  if (!isEnabled(env) || !env.CUSTOMS_AUTH_DB) return;
  await runOutbox(env.CUSTOMS_AUTH_DB, env);
  await runDailyReport(env.CUSTOMS_AUTH_DB, env);
}
