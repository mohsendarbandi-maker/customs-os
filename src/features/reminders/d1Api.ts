import { isCloudflareD1AuthHost } from '../../lib/recoveryHost';

export const usesD1OperationalModules = (): boolean => isCloudflareD1AuthHost();

export async function d1OperationalRequest<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({} as T)) as T;
  const envelope = payload as { ok?: boolean; error?: string };
  if (!response.ok || envelope.ok === false) {
    throw new Error(envelope.error || 'OPERATIONAL_D1_REQUEST_FAILED');
  }
  return payload;
}

export const d1JsonBody = (value: unknown): string => JSON.stringify(value);
