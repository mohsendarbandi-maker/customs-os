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
    'window_started_at = CASE WHEN julianday(window_started_at) <= julianday(?, \'-10 minutes\') THEN excluded.window_started_at ELSE window_started_at END',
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
      !/^pbkdf2-sha256\$(?:[1-9][0-9]{4,5}|1000000)\$[0-9a-f]{32}\$[0-9a-f]{64}$/i.test(verifier)) {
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

    // Claim and create the credential in one D1 batch. D1 batches are transactional:
    // a uniqueness failure in the INSERT rolls back the consumed_at update, so the
    // broker can retry with a valid code instead of being stranded with a burned token.
    const enrollmentResults = await database.batch([
      database.prepare(
        'UPDATE customs_os_broker_enrollments SET consumed_at = ? ' +
        'WHERE id = ? AND code_hash = ? AND consumed_at IS NULL AND expires_at > ?',
      ).bind(nowIso, enrollment.id, codeHash, nowIso),
      database.prepare(
        'INSERT INTO customs_admin_user_credentials (email, user_id, verifier) ' +
        'SELECT ?, ?, ? WHERE EXISTS (' +
        'SELECT 1 FROM customs_os_broker_enrollments ' +
        'WHERE id = ? AND code_hash = ? AND consumed_at = ?)',
      ).bind(email, enrollment.broker_user_id, verifier, enrollment.id, codeHash, nowIso),
    ]);
    const claimResult = enrollmentResults[0] as { meta?: { changes?: number } } | undefined;
    const insertResult = enrollmentResults[1] as { meta?: { changes?: number } } | undefined;
    if (Number(claimResult?.meta?.changes ?? 0) !== 1 ||
        Number(insertResult?.meta?.changes ?? 0) !== 1) {
      return json({ error: 'ENROLLMENT_ALREADY_USED' }, 409);
    }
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

export function brokerEnrollmentPage(): Response {
  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>فعال‌سازی حساب کارگزار</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1f5f9;color:#0f172a;font:16px system-ui,-apple-system,sans-serif;padding:20px}.card{width:min(100%,440px);background:white;border:1px solid #dbe4ee;border-radius:18px;padding:26px;box-shadow:0 12px 40px #0f172a12}h1{font-size:22px;margin:0 0 8px}p{color:#475569;line-height:1.8}label{display:block;margin:16px 0 6px;font-weight:600}input{width:100%;padding:13px;border:1px solid #cbd5e1;border-radius:10px;font:inherit}button{width:100%;margin-top:20px;padding:13px;border:0;border-radius:10px;background:#0f766e;color:white;font:inherit;font-weight:700}button:disabled{opacity:.6}#status{min-height:28px;margin-top:14px;font-size:14px}
</style></head><body><main class="card"><h1>فعال‌سازی حساب کارگزار</h1><p>برای تکمیل ثبت‌نام، رمز عبور خود را تعیین کنید. رمز فقط در همین مرورگر به کلید امن تبدیل می‌شود و به سرور ارسال نخواهد شد.</p>
<form id="form"><label for="password">رمز عبور جدید</label><input id="password" type="password" autocomplete="new-password" minlength="12" required><label for="confirm">تکرار رمز عبور</label><input id="confirm" type="password" autocomplete="new-password" minlength="12" required><button id="submit" type="submit">فعال‌سازی حساب</button></form><div id="status" role="status" aria-live="polite"></div></main>
<script>
const form=document.getElementById('form'),status=document.getElementById('status'),submit=document.getElementById('submit');
const params=new URLSearchParams(location.search),code=params.get('code')||'',email=(params.get('email')||'').trim().toLowerCase();
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
form.addEventListener('submit',async event=>{
 event.preventDefault();const password=document.getElementById('password').value,confirm=document.getElementById('confirm').value;
 if(!/^[0-9a-f]{64}$/i.test(code)||!email.includes('@')){status.textContent='لینک ثبت‌نام معتبر نیست.';return}
 if(password.length<12){status.textContent='رمز عبور باید حداقل ۱۲ نویسه باشد.';return}
 if(password!==confirm){status.textContent='تکرار رمز عبور مطابقت ندارد.';return}
 submit.disabled=true;status.textContent='در حال فعال‌سازی…';
 try{
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},key,256);
  const verifier='pbkdf2-sha256$100000$'+hex(salt)+'$'+hex(bits);
  const response=await fetch('/api/auth/broker-enrollment/complete',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify({code,email,verifier})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error==='ENROLLMENT_INVALID_OR_EXPIRED'?'لینک منقضی شده یا قبلاً استفاده شده است.':result.error==='RATE_LIMITED'?'تعداد تلاش‌ها بیش از حد مجاز است.': 'فعال‌سازی انجام نشد؛ با مدیر سامانه تماس بگیرید.');
  form.reset();status.textContent='حساب شما فعال شد. اکنون می‌توانید با ایمیل و رمز انتخابی خود وارد شوید.';
 }catch(error){status.textContent=error instanceof Error?error.message:'خطای ارتباط با سرور.';submit.disabled=false}
});
</script></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store, private',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}
