import type { AuthD1Database } from './auth-api';

interface EnrollmentProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}

interface BrokerEnrollmentAccount extends EnrollmentProfile {
  email: string | null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, private',
      'x-content-type-options': 'nosniff',
    },
  });
}

function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 254) : '';
}

function token(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 4096) return null;
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

async function reserveAttempt(database: AuthD1Database, ipHash: string, now: string): Promise<boolean> {
  await database.prepare(
    'INSERT INTO customs_os_broker_enrollment_attempts (ip_hash, window_started_at, attempts) VALUES (?, ?, 1) ' +
    'ON CONFLICT(ip_hash) DO UPDATE SET ' +
    'attempts = CASE WHEN julianday(window_started_at) <= julianday(?, \'-10 minutes\') THEN 1 ELSE attempts + 1 END, ' +
    'window_started_at = CASE WHEN window_started_at <= datetime(?, \'-10 minutes\') THEN excluded.window_started_at ELSE window_started_at END',
  ).bind(ipHash, now, now, now).run();
  const row = await database.prepare(
    'SELECT attempts FROM customs_os_broker_enrollment_attempts WHERE ip_hash = ?',
  ).bind(ipHash).first<{ attempts: number }>();
  return Number(row?.attempts ?? 99) <= 10;
}

async function createEnrollment(
  request: Request,
  database: AuthD1Database,
  url: URL,
  actor: EnrollmentProfile,
): Promise<Response> {
  if (actor.role !== 'owner' || !actor.is_active) return json({ error: 'FORBIDDEN' }, 403);
  const body = await readBody(request);
  if (!body) return json({ error: 'INVALID_REQUEST' }, 400);
  const brokerUserId = typeof body.broker_user_id === 'string' ? body.broker_user_id.trim() : '';
  const email = normalizeEmail(body.email);
  if (!brokerUserId || email.length < 3 || !email.includes('@')) return json({ error: 'INVALID_REQUEST' }, 400);

  const now = new Date();
  const createdAt = now.toISOString();
  const ipHash = await sha256(request.headers.get('cf-connecting-ip') || 'unknown');
  try {
    if (!await reserveAttempt(database, ipHash, createdAt)) {
      return json({ error: 'RATE_LIMITED' }, 429);
    }
    const broker = await database.prepare(
      'SELECT id, organization_id, role, is_active FROM profiles WHERE id = ? AND organization_id = ? LIMIT 1',
    ).bind(brokerUserId, actor.organization_id).first<EnrollmentProfile>();
    if (!broker || broker.role !== 'broker' || !(broker.is_active === true || broker.is_active === 1)) {
      return json({ error: 'BROKER_PROFILE_NOT_ELIGIBLE' }, 404);
    }
    const existing = await database.prepare(
      'SELECT user_id FROM customs_admin_user_credentials WHERE user_id = ? OR email = ? LIMIT 1',
    ).bind(brokerUserId, email).first<{ user_id: string }>();
    if (existing) return json({ error: 'BROKER_CREDENTIAL_ALREADY_EXISTS' }, 409);

    const enrollmentCode = token();
    const codeHash = await sha256(enrollmentCode);
    const enrollmentId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    await database.batch([
      database.prepare(
        'UPDATE customs_os_broker_enrollments SET consumed_at = ? WHERE broker_user_id = ? AND consumed_at IS NULL',
      ).bind(createdAt, brokerUserId),
      database.prepare(
        'INSERT INTO customs_os_broker_enrollments ' +
        '(id, organization_id, broker_user_id, email_normalized, code_hash, created_by, created_at, expires_at, consumed_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)',
      ).bind(enrollmentId, actor.organization_id, brokerUserId, email, codeHash, actor.id, createdAt, expiresAt),
    ]);
    const enrollmentUrl = new URL('/broker-enrollment', url.origin);
    enrollmentUrl.searchParams.set('code', enrollmentCode);
    enrollmentUrl.searchParams.set('email', email);
    return json({ enrollment_url: enrollmentUrl.toString(), expires_at: expiresAt });
  } catch {
    return json({ error: 'BROKER_ENROLLMENT_UNAVAILABLE' }, 503);
  }
}

async function completeEnrollment(
  request: Request,
  database: AuthD1Database,
  url: URL,
): Promise<Response> {
  const body = await readBody(request);
  if (!body || Object.prototype.hasOwnProperty.call(body, 'password')) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  const code = typeof body.code === 'string' ? body.code : '';
  const email = normalizeEmail(body.email);
  const verifier = typeof body.verifier === 'string' ? body.verifier : '';
  if (!/^[0-9a-f]{64}$/i.test(code) || email.length < 3 || !email.includes('@') ||
      !/^pbkdf2-sha256\$[0-9]{5,8}\$[0-9a-f]{32,128}\$[0-9a-f]{64}$/i.test(verifier)) {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }
  if (url.protocol !== 'https:' || !sameOrigin(request, url)) return json({ error: 'ORIGIN_FORBIDDEN' }, 403);

  const now = new Date();
  const nowIso = now.toISOString();
  const ipHash = await sha256(request.headers.get('cf-connecting-ip') || 'unknown');
  try {
    if (!await reserveAttempt(database, ipHash, nowIso)) return json({ error: 'RATE_LIMITED' }, 429);
    const codeHash = await sha256(code);
    const enrollment = await database.prepare(
      'SELECT id, organization_id, broker_user_id, email_normalized, expires_at, consumed_at ' +
      'FROM customs_os_broker_enrollments WHERE code_hash = ? LIMIT 1',
    ).bind(codeHash).first<{
      id: string; organization_id: string; broker_user_id: string;
      email_normalized: string; expires_at: string; consumed_at: string | null;
    }>();
    if (!enrollment || enrollment.email_normalized !== email || enrollment.consumed_at ||
        !Number.isFinite(Date.parse(enrollment.expires_at)) ||
        Date.parse(enrollment.expires_at) <= now.getTime() ||
        Date.parse(enrollment.expires_at) > now.getTime() + 24 * 60 * 60 * 1000 + 60_000) {
      return json({ error: 'ENROLLMENT_INVALID_OR_EXPIRED' }, 400);
    }
    const broker = await database.prepare(
      'SELECT id, organization_id, role, is_active FROM profiles WHERE id = ? AND organization_id = ? LIMIT 1',
    ).bind(enrollment.broker_user_id, enrollment.organization_id).first<EnrollmentProfile>();
    if (!broker || broker.role !== 'broker' || !(broker.is_active === true || broker.is_active === 1)) {
      return json({ error: 'BROKER_PROFILE_NOT_ELIGIBLE' }, 403);
    }
    const existing = await database.prepare(
      'SELECT user_id FROM customs_admin_user_credentials WHERE user_id = ? OR email = ? LIMIT 1',
    ).bind(enrollment.broker_user_id, email).first<{ user_id: string }>();
    if (existing) return json({ error: 'BROKER_CREDENTIAL_ALREADY_EXISTS' }, 409);

    const consumed = await database.prepare(
      'UPDATE customs_os_broker_enrollments SET consumed_at = ? ' +
      'WHERE id = ? AND code_hash = ? AND consumed_at IS NULL AND expires_at > ?',
    ).bind(nowIso, enrollment.id, codeHash, nowIso).run();
    if (Number(consumed.meta?.changes ?? 0) !== 1) return json({ error: 'ENROLLMENT_ALREADY_USED' }, 409);

    const inserted = await database.prepare(
      'INSERT OR IGNORE INTO customs_admin_user_credentials (email, user_id, verifier) VALUES (?, ?, ?)',
    ).bind(email, enrollment.broker_user_id, verifier).run();
    if (Number(inserted.meta?.changes ?? 0) !== 1) return json({ error: 'ENROLLMENT_RETRY_REQUIRED' }, 409);
    return json({ enrolled: true });
  } catch {
    return json({ error: 'BROKER_ENROLLMENT_UNAVAILABLE' }, 503);
  }
}

export async function handleBrokerEnrollmentApi(
  request: Request,
  database: AuthD1Database,
  url: URL,
  actor: EnrollmentProfile | null,
): Promise<Response | null> {
  if (url.pathname === '/api/auth/broker-enrollment') {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    if (!actor) return json({ error: 'UNAUTHENTICATED' }, 401);
    if (url.protocol !== 'https:' || !sameOrigin(request, url)) return json({ error: 'ORIGIN_FORBIDDEN' }, 403);
    return createEnrollment(request, database, url, actor);
  }
  if (url.pathname === '/api/auth/broker-enrollment/complete') {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    return completeEnrollment(request, database, url);
  }
  return null;
}
