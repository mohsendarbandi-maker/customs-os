interface D1SessionStatement {
  bind(...values: unknown[]): D1SessionStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
}

export interface CloudflareAuthSessionDatabase {
  prepare(sql: string): D1SessionStatement;
}

export interface CloudflareAuthSession {
  user_id: string;
  token_hash: string;
  session_id: string;
}

interface SessionRow {
  user_id: string;
  session_id: string | null;
  expires_at: string;
  revoked_at: string | null;
}

const AUTH_COOKIE_NAMES = ['__Host-customs_os_session', '__Host-customs_os_stage_session', 'customs_os_session', 'customs_os_stage_session'] as const;

function readAuthToken(request: Request): string | null {
  const cookies = new Map<string, string>();
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (!AUTH_COOKIE_NAMES.includes(name as (typeof AUTH_COOKIE_NAMES)[number])) continue;
    cookies.set(name, part.slice(separator + 1).trim());
  }

  for (const name of AUTH_COOKIE_NAMES) {
    const token = cookies.get(name);
    if (token) return token;
  }
  return null;
}

async function hashSessionToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function resolveCloudflareAuthSession(
  request: Request,
  database: CloudflareAuthSessionDatabase,
): Promise<CloudflareAuthSession | null> {
  const token = readAuthToken(request);
  if (!token || token.length > 512) return null;

  const tokenHash = await hashSessionToken(token);
  const session = await database.prepare(
    'SELECT user_id, session_id, expires_at, revoked_at FROM customs_admin_sessions WHERE token_hash = ? LIMIT 1',
  ).bind(tokenHash).first<SessionRow>();

  if (!session || !session.user_id || !session.session_id || session.revoked_at) return null;
  const expiresAt = Date.parse(session.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;

  return {
    user_id: session.user_id,
    token_hash: tokenHash,
    session_id: session.session_id,
  };
}
