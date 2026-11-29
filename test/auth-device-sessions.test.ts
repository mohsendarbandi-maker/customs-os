import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const authContext = read('src/context/AuthContext.tsx');
const sessionLifecycle = read('src/components/SessionLifecycle.tsx');
const sessionPanel = read('src/components/SessionManagementPanel.tsx');
const app = read('src/App.tsx');
const worker = read('worker/migration-staging.ts');
const migration = read('supabase/migrations/20261031134658_user_device_sessions.sql');

describe('multi-device authentication migration boundary', () => {
  it('keeps ordinary logout scoped to the current browser session', () => {
    const signOutBody = authContext.slice(
      authContext.indexOf('const signOut = useCallback'),
      authContext.indexOf('const refreshProfile', authContext.indexOf('const signOut = useCallback')),
    );
    expect(signOutBody).toContain("fetch('/api/auth/logout'");
    expect(signOutBody).toContain("method: 'POST'");
    expect(signOutBody).toContain("credentials: 'same-origin'");
    expect(signOutBody).toContain("cache: 'no-store'");
    expect(signOutBody).not.toContain('supabase');
    expect(worker).toContain("JSON.stringify({ scope: 'current_device' })");
    expect(worker).toContain('DELETE FROM customs_admin_sessions WHERE token_hash = ?');
  });

  it('gates cross-device management until the authenticated D1 endpoint is mounted', () => {
    expect(sessionPanel).toContain('CloudflareTransferNotice');
    expect(sessionPanel).not.toContain('supabase');
    expect(sessionPanel).toContain('موقتاً غیرفعال است');
  });

  it('does not keep a background Supabase realtime device listener active', () => {
    expect(app).toContain('<SessionLifecycle/>');
    expect(sessionLifecycle).not.toContain('supabase');
    expect(sessionLifecycle).not.toContain('user_device_sessions');
    expect(sessionLifecycle).toContain('return null');
  });

  it('retains the restrictive legacy schema archive while the Cloudflare migration is pending', () => {
    expect(migration).toContain('alter table public.user_device_sessions enable row level security');
    expect(migration).toContain('(select auth.uid()) = user_id');
    expect(migration).toContain('A revoked device session cannot be reactivated');
  });
});
