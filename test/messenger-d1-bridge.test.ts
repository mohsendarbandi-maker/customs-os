import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('D1-authenticated messenger inbox bridge', () => {
  const worker = read('worker/index.ts');
  const gateway = read('supabase/functions/messenger-gateway/index.ts');
  const panel = read('src/features/chat/MessengerInboxPanel.tsx');
  const migration = read('supabase/migrations/20261206130000_messenger_bridge_nonce_replay_protection.sql');

  it('signs only the allowlisted inbox routes using the authenticated D1 profile', () => {
    expect(worker).toContain('MESSENGER_BRIDGE_SECRET');
    expect(worker).toContain("['/api/messenger/connections', '/api/messenger/chats', '/api/messenger/messages']");
    expect(worker).toContain('resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB)');
    expect(worker).toContain('x-customs-bridge-signature');
    expect(worker).toContain("['owner', 'admin'].includes(profile.role)");
  });

  it('verifies HMAC, timestamp, organization scope, manager role, and nonce replay protection', () => {
    expect(gateway).toContain('async function verifyD1Bridge');
    expect(gateway).toContain('AUTH_BRIDGE_EXPIRED');
    expect(gateway).toContain('AUTH_BRIDGE_REPLAY_REJECTED');
    expect(gateway).toContain('.eq("organization_id",organizationId)');
    expect(gateway).toContain('messenger_bridge_nonces');
  });

  it('allows the same-origin D1 session when there is no Supabase Auth bearer token', () => {
    expect(panel).toContain('if(jwt)headers.set(\'Authorization\',\'Bearer \'+jwt)');
    expect(panel).not.toContain('if(!jwt)throw');
  });

  it('stores only replay nonces, with RLS and service-role-only access', () => {
    expect(migration).toContain('nonce uuid primary key');
    expect(migration).toContain('enable row level security');
    expect(migration).toContain('revoke all on public.messenger_bridge_nonces from public, anon, authenticated');
    expect(migration).toContain('grant all on public.messenger_bridge_nonces to service_role');
  });
});
