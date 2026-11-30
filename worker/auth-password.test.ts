import { describe, expect, it } from 'vitest';
import { createCloudflareLoginProof } from '../src/lib/cloudflareLoginProof';
import { readFileSync } from 'node:fs';
import { cpuUsage } from 'node:process';
import {
  AUTH_PASSWORD_PARAMETERS,
  getPasswordChallengeParameters,
  hashPassword,
  verifyPassword,
  verifyPasswordProof,
} from './auth-password';

describe('Worker PBKDF2 password verifier', () => {
  it('uses the single shared iteration parameter and configured byte lengths', () => {
    const source = JSON.parse(
      readFileSync(new URL('./auth-password-parameters.json', import.meta.url), 'utf8'),
    ) as { iterations: number; saltBytes: number; derivedKeyBytes: number };

    expect(AUTH_PASSWORD_PARAMETERS.iterations).toBe(source.iterations);
    expect(AUTH_PASSWORD_PARAMETERS.saltBytes).toBe(source.saltBytes);
    expect(AUTH_PASSWORD_PARAMETERS.derivedKeyBytes).toBe(source.derivedKeyBytes);
    expect(AUTH_PASSWORD_PARAMETERS.iterations).toBeGreaterThanOrEqual(AUTH_PASSWORD_PARAMETERS.minVerifierIterations);
    expect(AUTH_PASSWORD_PARAMETERS.iterations).toBeLessThanOrEqual(AUTH_PASSWORD_PARAMETERS.maxVerifierIterations);
  });

  it('accepts a synthetic correct password and rejects a synthetic wrong password', async () => {
    const password = 'synthetic-only-password-A';
    const verifier = await hashPassword(password);

    expect(verifier.startsWith('pbkdf2-sha256$' + AUTH_PASSWORD_PARAMETERS.iterations + '$')).toBe(true);
    expect(await verifyPassword(password, verifier)).toBe(true);
    expect(await verifyPassword('synthetic-only-password-B', verifier)).toBe(false);
  });

  it('accepts a self-describing verifier created with an earlier supported iteration count', async () => {
    const password = 'synthetic-only-password-upgrade';
    const salt = new Uint8Array(AUTH_PASSWORD_PARAMETERS.saltBytes).fill(7);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: AUTH_PASSWORD_PARAMETERS.minVerifierIterations,
    }, key, AUTH_PASSWORD_PARAMETERS.derivedKeyBytes * 8);
    const hex = (bytes: Uint8Array) =>
      Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const verifier = [
      'pbkdf2-sha256',
      String(AUTH_PASSWORD_PARAMETERS.minVerifierIterations),
      hex(salt),
      hex(new Uint8Array(bits)),
    ].join('$');

    await expect(verifyPassword(password, verifier)).resolves.toBe(true);
  });

  it('rejects a missing account verifier after performing dummy PBKDF2 work', async () => {
    await expect(verifyPassword('synthetic-only-password-C', null)).resolves.toBe(false);
  });

  it('generates different salts and verifier strings for the same synthetic password', async () => {
    const password = 'synthetic-only-password-D';
    const first = await hashPassword(password);
    const second = await hashPassword(password);

    expect(first).not.toBe(second);
    expect(first.split('$')[2]).not.toBe(second.split('$')[2]);
    expect(await verifyPassword(password, first)).toBe(true);
    expect(await verifyPassword(password, second)).toBe(true);
  });

  it('rejects malformed, downgraded and excessive-iteration verifier formats', async () => {
    const password = 'synthetic-only-password-E';
    await expect(verifyPassword(password, 'invalid')).resolves.toBe(false);
    await expect(
      verifyPassword(password, 'pbkdf2-sha256$1$' + '00'.repeat(AUTH_PASSWORD_PARAMETERS.saltBytes) + '$' + '00'.repeat(AUTH_PASSWORD_PARAMETERS.derivedKeyBytes)),
    ).resolves.toBe(false);
    await expect(
      verifyPassword(
        password,
        'pbkdf2-sha256$' + String(AUTH_PASSWORD_PARAMETERS.maxVerifierIterations + 1) +
          '$' + '00'.repeat(AUTH_PASSWORD_PARAMETERS.saltBytes) +
          '$' + '00'.repeat(AUTH_PASSWORD_PARAMETERS.derivedKeyBytes),
      ),
    ).resolves.toBe(false);
  });


  it('verifies a browser-derived PBKDF2 HMAC proof with the stored verifier', async () => {
    const password = 'synthetic-only-password-browser-proof';
    const verifier = await hashPassword(password);
    const parameters = getPasswordChallengeParameters(verifier);
    const challenge = 'ab'.repeat(32);
    const challengeId = crypto.randomUUID();
    const proof = await createCloudflareLoginProof({
      password,
      challenge_id: challengeId,
      challenge,
      salt: parameters.salt,
      iterations: parameters.iterations,
    });
    const digest = new Uint8Array(await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(challenge),
    ));
    const digestHex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const message = 'customs-os:login:' + challengeId + ':' + digestHex;

    expect(await verifyPasswordProof(proof, message, verifier)).toBe(true);
    expect(await verifyPasswordProof('0'.repeat(64), message, verifier)).toBe(false);
    expect(proof).not.toContain(verifier);
  });

  it('uses the same public dummy salt for unknown or malformed account challenges', () => {
    const first = getPasswordChallengeParameters(null);
    const second = getPasswordChallengeParameters('malformed-verifier');
    expect(first.iterations).toBe(AUTH_PASSWORD_PARAMETERS.iterations);
    expect(second.iterations).toBe(AUTH_PASSWORD_PARAMETERS.iterations);
    expect(first.salt).toMatch(/^[0-9a-f]{32}$/i);
    expect(second.salt).toMatch(/^[0-9a-f]{32}$/i);
    expect(first.salt).toBe(second.salt);
  });

  it('records CPU and wall-clock cost for the configured PBKDF2 iteration count', async () => {
    const startCpu = cpuUsage();
    const startWall = performance.now();
    const verifier = await hashPassword('synthetic-only-password-cpu-measurement');
    const wallTimeMs = performance.now() - startWall;
    const cpu = cpuUsage(startCpu);
    const cpuTimeMs = (cpu.user + cpu.system) / 1000;

    expect(await verifyPassword('synthetic-only-password-cpu-measurement', verifier)).toBe(true);
    console.info('[PBKDF2_CPU_MEASUREMENT]', JSON.stringify({
      algorithm: 'PBKDF2-SHA-256',
      iterations: AUTH_PASSWORD_PARAMETERS.iterations,
      cpuTimeMs: Number(cpuTimeMs.toFixed(3)),
      wallTimeMs: Number(wallTimeMs.toFixed(3)),
      runtime: 'Node.js CI test process; not a Cloudflare Worker CPU sample',
    }));
  });
});
