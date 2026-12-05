import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createCloudflareLoginProof } from '../src/lib/cloudflareLoginProof';
import { hashPassword, verifyPasswordProof } from '../worker/auth-password';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

describe('Cloudflare D1 production login regression', () => {
  it('creates a proof accepted by the deployed Worker verifier format', async () => {
    const password = 'Customs-OS-Test-Password-2026';
    const verifier = await hashPassword(password);
    const [, iterationText, salt] = verifier.split('$');
    const challenge = {
      challenge_id: 'a1b2c3d4-e5f6-4a12-8b34-567890abcdef',
      challenge: 'ab'.repeat(32),
      salt,
      iterations: Number(iterationText),
    };

    const proof = await createCloudflareLoginProof({
      ...challenge,
      password,
    });
    const digest = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(challenge.challenge)),
    );
    const message = 'customs-os:login:' + challenge.challenge_id + ':' + toHex(digest);

    await expect(verifyPasswordProof(proof, message, verifier)).resolves.toBe(true);
    await expect(verifyPasswordProof(proof, message + ':wrong', verifier)).resolves.toBe(false);
  });

  it('uses the D1 challenge/proof contract and never posts the raw password', () => {
    const login = read('src/pages/LoginPage.tsx');
    expect(login).toContain("fetch('/api/auth/challenge'");
    expect(login).toContain('createCloudflareLoginProof');
    expect(login).toContain("fetch('/api/auth/login'");
    expect(login).toContain('challenge_id: challengeResult.challenge_id');
    expect(login).toContain('proof,');
    expect(login).not.toContain('supabase.auth.signInWithPassword');
    expect(login).not.toMatch(/JSON\.stringify\(\{[^}]*password/);
  });

  it('restores, refreshes and revokes the D1 HttpOnly session on production domains', () => {
    const auth = read('src/context/AuthContext.tsx');
    const hosts = read('src/lib/recoveryHost.ts');

    expect(hosts).toContain('isCloudflareD1AuthHost');
    expect(hosts).toContain("'darbandicommercial.ir'");
    expect(hosts).toContain("'mobile.darbandicommercial.ir'");
    expect(auth).toContain('isCloudflareD1AuthHost()');
    expect(auth).toContain("fetch('/api/auth/session'");
    expect(auth).toContain("fetch('/api/auth/logout'");
  });
});
