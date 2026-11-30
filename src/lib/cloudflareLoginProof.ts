import parameters from '../../worker/auth-password-parameters.json';

export interface CloudflareLoginChallenge {
  challenge_id: string;
  challenge: string;
  salt: string;
  iterations: number;
}

export interface CloudflareLoginProofInput extends CloudflareLoginChallenge {
  password: string;
}

function fromHex(value: string, expectedBytes: number, field: string): Uint8Array {
  if (
    typeof value !== 'string' ||
    value.length !== expectedBytes * 2 ||
    !/^[0-9a-f]+$/i.test(value)
  ) {
    throw new Error(`پاسخ سرور برای ${field} معتبر نیست. صفحه را تازه‌سازی و دوباره تلاش کنید.`);
  }

  const bytes = new Uint8Array(expectedBytes);
  for (let index = 0; index < expectedBytes; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Derives the stored PBKDF2 verifier in the browser and uses it to authenticate
 * the Worker-issued nonce. The password and derived verifier are never returned
 * and must never be included in a request body.
 */
export async function createCloudflareLoginProof(
  input: CloudflareLoginProofInput,
): Promise<string> {
  const {
    password,
    challenge_id: challengeId,
    challenge,
    salt,
    iterations,
  } = input;

  if (typeof password !== 'string' || password.length < 1 || password.length > 256) {
    throw new Error('رمز عبور باید بین ۱ تا ۲۵۶ نویسه باشد.');
  }
  if (
    typeof challengeId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(challengeId)
  ) {
    throw new Error('شناسهٔ Challenge از سرور معتبر نیست. صفحه را تازه‌سازی کنید.');
  }
  fromHex(challenge, 32, 'challenge');
  const saltBytes = fromHex(salt, Number(parameters.saltBytes), 'salt');
  const saltBuffer = new ArrayBuffer(saltBytes.byteLength);
  new Uint8Array(saltBuffer).set(saltBytes);
  const iterationCount = Number(iterations);
  if (
    !Number.isSafeInteger(iterationCount) ||
    iterationCount < Number(parameters.minVerifierIterations) ||
    iterationCount > Number(parameters.maxVerifierIterations)
  ) {
    throw new Error('پارامترهای امنیتی ورود معتبر نیستند. صفحه را تازه‌سازی کنید.');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('مرورگر فعلی از رمزنگاری امن ورود پشتیبانی نمی‌کند.');
  }

  try {
    const passwordKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const derivedBuffer = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: saltBuffer,
        iterations: iterationCount,
      },
      passwordKey,
      Number(parameters.derivedKeyBytes) * 8,
    );
    const verifierBytes = new Uint8Array(derivedBuffer);
    const proofKey = await crypto.subtle.importKey(
      'raw',
      verifierBytes,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    verifierBytes.fill(0);

    const challengeDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(challenge)));
    const message = `customs-os:login:${challengeId}:${toHex(challengeDigest)}`;
    const proof = new Uint8Array(await crypto.subtle.sign(
      'HMAC',
      proofKey,
      new TextEncoder().encode(message),
    ));
    return toHex(proof);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '';
    throw new Error(
      detail
        ? `ساخت پاسخ رمزنگاری ورود ناموفق بود: ${detail}`
        : 'ساخت پاسخ رمزنگاری ورود ناموفق بود. صفحه را تازه‌سازی و دوباره تلاش کنید.',
    );
  }
}
