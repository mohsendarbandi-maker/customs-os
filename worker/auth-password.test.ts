import { describe, expect, it } from 'vitest';
import {
  AUTH_PASSWORD_PARAMETERS,
  hashPassword,
  verifyPassword,
} from './auth-password';

describe('Worker PBKDF2 password verifier', () => {
  it('uses the single shared iteration parameter and the selected byte lengths', () => {
    expect(AUTH_PASSWORD_PARAMETERS.iterations).toBe(100_000);
    expect(AUTH_PASSWORD_PARAMETERS.minimumSupportedIterations).toBe(100_000);
    expect(AUTH_PASSWORD_PARAMETERS.saltBytes).toBe(16);
    expect(AUTH_PASSWORD_PARAMETERS.derivedKeyBytes).toBe(32);
  });

  it('accepts a synthetic correct password and rejects a synthetic wrong password', async () => {
    const password = 'synthetic-only-password-A';
    const verifier = await hashPassword(password);

    expect(await verifyPassword(password, verifier)).toBe(true);
    expect(await verifyPassword('synthetic-only-password-B', verifier)).toBe(false);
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

  it('rejects malformed, oversized and unsupported-iteration verifier formats', async () => {
    await expect(verifyPassword('synthetic-only-password-E', 'invalid')).resolves.toBe(false);
    await expect(verifyPassword('synthetic-only-password-E', 'pbkdf2-sha256$1
    await expect(
      verifyPassword('synthetic-only-password-E', 'pbkdf2-sha256$600000$00000000000000000000000000000000$' + '00'.repeat(32)),
    ).resolves.toBe(false);
  });
});
 + '00'.repeat(16) + '
    await expect(
      verifyPassword('synthetic-only-password-E', 'pbkdf2-sha256$600000$00000000000000000000000000000000$' + '00'.repeat(32)),
    ).resolves.toBe(false);
  });
});
 + '00'.repeat(32))).resolves.toBe(false);
    await expect(
      verifyPassword('synthetic-only-password-E', 'pbkdf2-sha256$600000$00000000000000000000000000000000$' + '00'.repeat(32)),
    ).resolves.toBe(false);
  });
});
