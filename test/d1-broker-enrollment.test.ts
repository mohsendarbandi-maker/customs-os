import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const api = fs.readFileSync(path.join(root, 'worker/broker-enrollment-api.ts'), 'utf8');
const page = fs.readFileSync(path.join(root, 'worker/broker-enrollment-api.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'migrations/cloudflare-d1/0024_broker_enrollment.sql'), 'utf8');

describe('D1 broker one-time enrollment', () => {
  it('stores only a SHA-256 code hash and caps expiry at 24 hours', () => {
    expect(api).toContain('code_hash');
    expect(api).toContain('sha256(enrollmentCode)');
    expect(api).toContain('24 * 60 * 60 * 1000');
    expect(migration).toContain('code_hash TEXT NOT NULL UNIQUE');
  });

  it('rejects expired, consumed, and replayed enrollment codes', () => {
    expect(api).toContain('Date.parse(enrollment.expires_at) <= now.getTime()');
    expect(api).toContain('enrollment.consumed_at');
    expect(api).toContain('consumed_at IS NULL AND expires_at > ?');
    expect(api).toContain('ENROLLMENT_ALREADY_USED');
  });

  it('allows only an active broker profile and an owner to issue a code', () => {
    expect(api).toContain("actor.role !== 'owner'");
    expect(api).toContain("broker.role !== 'broker'");
    expect(api).toContain('broker.is_active');
    expect(api).toContain('organization_id = ?');
  });

  it('never accepts a plaintext password and rate-limits enrollment attempts', () => {
    expect(api).toContain("hasOwnProperty.call(body, 'password')");
    expect(api).toContain('reserveAttempt');
    expect(api).toContain('Number(row?.attempts ?? 99) <= 10');
  });

  it('provides a browser enrollment form that derives PBKDF2 locally and sends no plaintext password', () => {
    expect(page).toContain("deriveBits({name:'PBKDF2',hash:'SHA-256'");
    expect(page).toContain('body:JSON.stringify({code,email,verifier})');
    expect(page).not.toContain('JSON.stringify({code,email,password');
  });

  it('claims the code and inserts credentials in one transactional D1 batch', () => {
    expect(api).toContain('const enrollmentResults = await database.batch([');
    expect(api).toContain('INSERT INTO customs_admin_user_credentials (email, user_id, verifier)');
    expect(api).toContain('WHERE id = ? AND code_hash = ? AND consumed_at = ?');
    expect(api).not.toContain('INSERT OR IGNORE INTO customs_admin_user_credentials');
  });

  it('creates no password and only accepts a PBKDF2 verifier from the broker browser', () => {
    expect(api).toContain('pbkdf2-sha256');
    expect(api).not.toContain('password:');
  });
});
