import { verifyPassword } from './auth-password';
import {
  AUTH_LOGIN_ATTEMPT_RESERVE_SQL,
  AUTH_LOGIN_LOCKOUT_MS,
  AUTH_LOGIN_MAX_ATTEMPTS,
  AUTH_LOGIN_WINDOW_SECONDS,
  getLoginLockRetrySeconds,
} from './auth-login-policy';
import {
  AUTH_SESSION_COOKIE_NAME,
  AUTH_SESSION_LIFETIME_SECONDS,
  buildAuthSessionCookie,
  readAuthSessionToken,
} from './auth-session-cookie';

interface AuthD1Statement {
  bind(...values: unknown[]): AuthD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface AuthD1Database {
  prepare(sql: string): AuthD1Statement;
  batch(statements: AuthD1Statement[]): Promise<unknown[]>;
}

interface ActiveAuthSession {
  user_id: string;
  token_hash: string;
  session_id: string;
}

interface AuthProfile {
  id: string;
  organization_id: string;
  role: string;
  client_id: string | null;
  full_name: string;
  phone: string | null;
  is_active: boolean;
}

interface AuthenticatedAccount {
  session: ActiveAuthSession;
  email: string;
  profile: AuthProfile;
}

interface ProfileCredentialRow {
  email: string;
  user_id: string;
  verifier: string | null;
  id: string | null;
  organization_id: string | null;
  role: string | null;
  client_id: string | null;
  full_name: string | null;
  phone: string | null;
  is_active: number | boolean | null;
}

function json(body: unknown, status = 200, extra: HeadersInit = {}): Response {
  const headers = new Headers(extra);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store, private');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('referrer-policy', 'same-origin');
  return new Response(JSON.stringify(body), { status, headers });
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

function createToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

function isSameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) &&
    request.headers.get('sec-fetch-site') !== 'cross-site';
}

function deviceLabelFromUserAgent(userAgent: string): string {
  if (/iPhone/i.test(userAgent)) return 'iPhone';
  if (/iPad/i.test(userAgent)) return 'iPad';
  if (/Android/i.test(userAgent)) return 'Android';
  if (/Windows/i.test(userAgent)) return 'Windows';
  if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macOS';
  if (/Linux/i.test(userAgent)) return 'Linux';
  return 'مرورگر وب';
}

async function getSession(
  request: Request,
  database: AuthD1Database,
): Promise<ActiveAuthSession | null> {
  const token = readAuthSessionToken(request);
  if (!token) return null;

  const tokenHash = await sha256(token);
  const row = await database.prepare(
    'SELECT user_id, expires_at, session_id, revoked_at FROM customs_admin_sessions WHERE token_hash = ? LIMIT 1',
  ).bind(tokenHash).first<{
    user_id: string;
    expires_at: string;
    session_id: string | null;
    revoked_at: string | null;
  }>();

  if (!row || !row.user_id || !row.session_id || row.revoked_at) return null;
  const expiresAt = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await database.prepare(
      'DELETE FROM customs_admin_sessions WHERE token_hash = ?',
    ).bind(tokenHash).run();
    return null;
  }

  return { user_id: row.user_id, token_hash: tokenHash, session_id: row.session_id };
}

async function getAuthenticatedAccount(
  request: Request,
  database: AuthD1Database,
): Promise<AuthenticatedAccount | null> {
  const session = await getSession(request, database);
  if (!session) return null;

  const row = await database.prepare(
    'SELECT c.email, p.id, p.organization_id, p.role, NULL AS client_id, p.full_name, NULL AS phone, p.is_active ' +
    'FROM customs_admin_credentials c JOIN profiles p ON p.id = c.user_id WHERE c.user_id = ? LIMIT 1',
  ).bind(session.user_id).first<{
    email: string;
    id: string;
    organization_id: string;
    role: string;
    client_id: string | null;
    full_name: string | null;
    phone: string | null;
    is_active: number | boolean;
  }>();

  if (
    !row?.id ||
    !row.organization_id ||
    !['owner', 'admin'].includes(row.role) ||
    !(row.is_active === true || row.is_active === 1)
  ) return null;

  return {
    session,
    email: row.email,
    profile: {
      id: row.id,
      organization_id: row.organization_id,
      role: row.role,
      client_id: row.client_id ?? null,
      full_name: row.full_name || '',
      phone: row.phone ?? null,
      is_active: true,
    },
  };
}

async function handleLogin(
  request: Request,
  database: AuthD1Database,
  url: URL,
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
  if (url.protocol !== 'https:') return json({ error: 'HTTPS_REQUIRED' }, 426);
  if (!isSameOrigin(request, url)) return json({ error: 'ORIGIN_FORBIDDEN' }, 403);

  // Rate limiting is checked before reading the credential row or running PBKDF2.
  const ipHash = await sha256(request.headers.get('cf-connecting-ip') || 'unknown');
  const now = Date.now();
  let previousAttempt: { window_started_at: string; attempts: number } | null;
  try {
    previousAttempt = await database.prepare(
      'SELECT window_started_at, attempts FROM customs_os_auth_login_attempts WHERE ip_hash = ?',
    ).bind(ipHash).first<{ window_started_at: string; attempts: number }>();
  } catch {
    return json({ error: 'AUTH_RATE_LIMIT_UNAVAILABLE' }, 503);
  }

  const previousRetry = previousAttempt
    ? getLoginLockRetrySeconds(Number(previousAttempt.attempts), previousAttempt.window_started_at, now)
    : 0;
  if (previousRetry > 0) {
    return json({ error: 'RATE_LIMITED', retry_after_seconds: previousRetry }, 429, {
      'retry-after': String(previousRetry),
    });
  }

  let body: { email?: unknown; password?: unknown };
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 8192) {
      return json({ error: 'INVALID_REQUEST' }, 400);
    }
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return json({ error: 'INVALID_REQUEST' }, 400);
    }
    body = parsed as { email?: unknown; password?: unknown };
  } catch {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
  const suppliedPassword = typeof body.password === 'string' ? body.password : '';
  const passwordTooLong = suppliedPassword.length > 256;
  const password = suppliedPassword.slice(0, 256);

  let credential: ProfileCredentialRow | null;
  try {
    credential = await database.prepare(
      'SELECT c.email, c.user_id, c.verifier, p.id, p.organization_id, p.role, ' +
      'NULL AS client_id, p.full_name, NULL AS phone, p.is_active ' +
      'FROM customs_admin_credentials c LEFT JOIN profiles p ON p.id = c.user_id ' +
      'WHERE c.email = ? LIMIT 1',
    ).bind(email).first<ProfileCredentialRow>();
  } catch {
    return json({ error: 'AUTH_NOT_CONFIGURED' }, 503);
  }

  // Atomically reserve the attempt before PBKDF2. This prevents simultaneous
  // requests from all passing the pre-check and starting expensive KDF work.
  const attemptedAt = new Date(now).toISOString();
  let attemptReservation: { attempts: number; window_started_at: string } | null;
  try {
    attemptReservation = await database.prepare(
      AUTH_LOGIN_ATTEMPT_RESERVE_SQL,
    ).bind(
      ipHash,
      attemptedAt,
      AUTH_LOGIN_WINDOW_SECONDS,
      AUTH_LOGIN_WINDOW_SECONDS,
      AUTH_LOGIN_MAX_ATTEMPTS,
    ).first<{ attempts: number; window_started_at: string }>();
  } catch {
    return json({ error: 'AUTH_RATE_LIMIT_UNAVAILABLE' }, 503);
  }
  if (!attemptReservation) return json({ error: 'AUTH_RATE_LIMIT_UNAVAILABLE' }, 503);

  const reservedAttempts = Number(attemptReservation.attempts);
  const retryAfter = getLoginLockRetrySeconds(
    reservedAttempts,
    attemptReservation.window_started_at,
    now,
  );
  if (reservedAttempts > AUTH_LOGIN_MAX_ATTEMPTS) {
    const waitSeconds = retryAfter || Math.ceil(AUTH_LOGIN_LOCKOUT_MS / 1000);
    return json({ error: 'RATE_LIMITED', retry_after_seconds: waitSeconds }, 429, {
      'retry-after': String(waitSeconds),
    });
  }

  // Unknown accounts and malformed verifiers still perform a fixed-cost dummy KDF.
  const passwordMatches = await verifyPassword(password, credential?.verifier ?? null);
  const profileIsUsable = Boolean(
    credential?.id &&
    credential.organization_id &&
    credential.role &&
    ['owner', 'admin'].includes(credential.role) &&
    (credential.is_active === true || credential.is_active === 1),
  );

  if (!passwordMatches || passwordTooLong || !profileIsUsable || !credential) {
    if (reservedAttempts >= AUTH_LOGIN_MAX_ATTEMPTS) {
      const remaining = getLoginLockRetrySeconds(
        reservedAttempts,
        attemptReservation.window_started_at,
        Date.now(),
      );
      return json({ error: 'RATE_LIMITED', retry_after_seconds: remaining }, 429, {
        'retry-after': String(remaining),
      });
    }
    // Unknown email, wrong password and inactive profile intentionally share one response.
    return json({ error: 'INVALID_CREDENTIALS' }, 401);
  }

  const token = createToken();
  const tokenHash = await sha256(token);
  const sessionId = crypto.randomUUID();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + AUTH_SESSION_LIFETIME_SECONDS * 1000).toISOString();
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 500);
  const deviceLabel = deviceLabelFromUserAgent(userAgent);
  const requestId = request.headers.get('cf-ray') || crypto.randomUUID();
  const authenticatedProfile: AuthProfile = {
    id: credential.id!,
    organization_id: credential.organization_id!,
    role: credential.role!,
    client_id: credential.client_id ?? null,
    full_name: credential.full_name || '',
    phone: credential.phone ?? null,
    is_active: true,
  };

  try {
    await database.batch([
      database.prepare(
        'DELETE FROM customs_os_auth_login_attempts WHERE ip_hash = ?',
      ).bind(ipHash),
      database.prepare(
        'INSERT INTO customs_admin_sessions ' +
        '(token_hash, user_id, expires_at, session_id, device_label, app_origin, last_seen_at, revoked_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
      ).bind(tokenHash, credential.user_id, expiresAt, sessionId, deviceLabel, url.origin, createdAt),
      database.prepare(
        'INSERT INTO customs_os_auth_events ' +
        '(id, actor_user_id, target_user_id, event_type, session_id, request_id, details_json, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        crypto.randomUUID(), credential.user_id, credential.user_id, 'login', sessionId, requestId,
        JSON.stringify({ device_label: deviceLabel }), createdAt,
      ),
    ]);
  } catch {
    return json({ error: 'AUTH_SESSION_CREATE_FAILED' }, 503);
  }

  return json({
    authenticated: true,
    user: {
      id: credential.user_id,
      email: credential.email,
      full_name: authenticatedProfile.full_name,
    },
    profile: authenticatedProfile,
    session_id: sessionId,
  }, 200, { 'set-cookie': buildAuthSessionCookie(token, AUTH_SESSION_LIFETIME_SECONDS) });
}

async function handleSession(
  request: Request,
  database: AuthD1Database,
  url: URL,
): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET' });
  if (!isSameOrigin(request, url)) return json({ error: 'ORIGIN_FORBIDDEN' }, 403);

  try {
    const account = await getAuthenticatedAccount(request, database);
    if (!account) return json({ authenticated: false });
    return json({
      authenticated: true,
      user: {
        id: account.profile.id,
        email: account.email,
        full_name: account.profile.full_name,
      },
      profile: account.profile,
      session_id: account.session.session_id,
    });
  } catch {
    return json({ error: 'AUTH_SESSION_UNAVAILABLE' }, 503);
  }
}

async function handleLogout(
  request: Request,
  database: AuthD1Database,
  url: URL,
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
  if (!isSameOrigin(request, url)) return json({ error: 'ORIGIN_FORBIDDEN' }, 403);

  try {
    const token = readAuthSessionToken(request);
    const activeSession = await getSession(request, database);
    if (token && activeSession) {
      const now = new Date().toISOString();
      const requestId = request.headers.get('cf-ray') || crypto.randomUUID();
      await database.batch([
        database.prepare(
          'DELETE FROM customs_admin_sessions WHERE token_hash = ?',
        ).bind(activeSession.token_hash),
        database.prepare(
          'INSERT INTO customs_os_auth_events ' +
          '(id, actor_user_id, target_user_id, event_type, session_id, request_id, details_json, created_at) ' +
          'SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0',
        ).bind(
          crypto.randomUUID(), activeSession.user_id, activeSession.user_id, 'logout',
          activeSession.session_id, requestId, JSON.stringify({ scope: 'current_device' }), now,
        ),
      ]);
    }
  } catch {
    return json({ error: 'AUTH_LOGOUT_FAILED' }, 503);
  }

  return json({ ok: true }, 200, { 'set-cookie': buildAuthSessionCookie('', 0) });
}

export async function handleAuthApi(
  request: Request,
  database: AuthD1Database,
  url: URL = new URL(request.url),
): Promise<Response | null> {
  if (url.pathname === '/api/auth/login') return handleLogin(request, database, url);
  if (url.pathname === '/api/auth/session') return handleSession(request, database, url);
  if (url.pathname === '/api/auth/logout') return handleLogout(request, database, url);
  return null;
}

export { AUTH_SESSION_COOKIE_NAME };
