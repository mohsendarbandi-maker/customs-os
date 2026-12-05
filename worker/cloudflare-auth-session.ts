import { readAuthSessionToken } from './auth-session-cookie';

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

function readAuthToken(request: Request): string | null {
  return readAuthSessionToken(request);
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
