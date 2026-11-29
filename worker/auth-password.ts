import parameters from './auth-password-parameters.json';

export const AUTH_PASSWORD_PARAMETERS = Object.freeze({
  iterations: parameters.iterations,
  saltBytes: parameters.saltBytes,
  derivedKeyBytes: parameters.derivedKeyBytes,
  minVerifierIterations: parameters.minVerifierIterations,
  maxVerifierIterations: parameters.maxVerifierIterations,
});

const VERIFIER_ALGORITHM = 'pbkdf2-sha256';
const DUMMY_SALT = new Uint8Array(AUTH_PASSWORD_PARAMETERS.saltBytes);
const DUMMY_HASH = new Uint8Array(AUTH_PASSWORD_PARAMETERS.derivedKeyBytes);

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string, expectedBytes: number): Uint8Array | null {
  if (value.length !== expectedBytes * 2 || !/^[0-9a-f]+$/i.test(value)) return null;
  const bytes = new Uint8Array(expectedBytes);
  for (let index = 0; index < expectedBytes; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqualBytes(left: Uint8Array, right: Uint8Array): boolean {
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

async function derivePasswordBytes(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations,
    },
    key,
    AUTH_PASSWORD_PARAMETERS.derivedKeyBytes * 8,
  );
  return new Uint8Array(derived);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(AUTH_PASSWORD_PARAMETERS.saltBytes);
  crypto.getRandomValues(salt);
  const hash = await derivePasswordBytes(password, salt, AUTH_PASSWORD_PARAMETERS.iterations);
  return [
    VERIFIER_ALGORITHM,
    String(AUTH_PASSWORD_PARAMETERS.iterations),
    toHex(salt),
    toHex(hash),
  ].join('$');
}

interface ParsedVerifier {
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
}

function parseVerifier(verifier: string | null | undefined): ParsedVerifier | null {
  if (!verifier || verifier.length > 256) return null;
  const parts = verifier.split('$');
  if (parts.length !== 4 || parts[0] !== VERIFIER_ALGORITHM) return null;

  const iterations = Number(parts[1]);
  if (
    !Number.isSafeInteger(iterations) ||
    iterations < AUTH_PASSWORD_PARAMETERS.minVerifierIterations ||
    iterations > AUTH_PASSWORD_PARAMETERS.maxVerifierIterations
  ) {
    return null;
  }

  const salt = fromHex(parts[2], AUTH_PASSWORD_PARAMETERS.saltBytes);
  const hash = fromHex(parts[3], AUTH_PASSWORD_PARAMETERS.derivedKeyBytes);
  if (!salt || !hash) return null;
  return { iterations, salt, hash };
}

/**
 * Unknown users and malformed credentials still perform a fixed-cost KDF.
 * Callers should return the same response for both missing and incorrect credentials.
 */
export async function verifyPassword(
  password: string,
  verifier: string | null | undefined,
): Promise<boolean> {
  const parsed = parseVerifier(verifier);
  if (!parsed) {
    const dummyResult = await derivePasswordBytes(
      password,
      DUMMY_SALT,
      AUTH_PASSWORD_PARAMETERS.iterations,
    );
    constantTimeEqualBytes(dummyResult, DUMMY_HASH);
    return false;
  }

  const actual = await derivePasswordBytes(password, parsed.salt, parsed.iterations);
  return constantTimeEqualBytes(actual, parsed.hash);
}
