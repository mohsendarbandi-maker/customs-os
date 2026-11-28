type EdgeError = { message: string; code?: string };
type EdgeResponse<T = unknown> = { data: T | null; error: EdgeError | null };
type EdgeInvokeOptions = { body?: Record<string, unknown> };

const TRANSFER_MESSAGE = 'این سرویس هنوز به Cloudflare منتقل نشده است.';

export async function invokeEdgeFunction<T = unknown>(
  name: string,
  { body = {} }: EdgeInvokeOptions = {},
): Promise<EdgeResponse<T>> {
  if (!name || !/^[a-z0-9-]+$/i.test(name)) {
    return { data: null, error: { code: 'INVALID_SERVICE_NAME', message: 'نام سرویس معتبر نیست.' } };
  }

  try {
    const response = await fetch('/api/edge/' + encodeURIComponent(name), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });

    if (response.status === 503 || response.status === 404 || response.status === 410) {
      return { data: null, error: { code: 'CLOUDFLARE_TRANSFER_IN_PROGRESS', message: TRANSFER_MESSAGE } };
    }
    const payload = await response.json().catch(() => null) as { error?: unknown; message?: unknown } | null;
    if (!response.ok) {
      return { data: null, error: { code: 'SERVICE_UNAVAILABLE', message: TRANSFER_MESSAGE } };
    }
    if (payload && (typeof payload.error === 'string' || typeof payload.message === 'string')) {
      return { data: null, error: { code: 'SERVICE_UNAVAILABLE', message: TRANSFER_MESSAGE } };
    }
    return { data: payload as T, error: null };
  } catch {
    return { data: null, error: { code: 'CLOUDFLARE_TRANSFER_IN_PROGRESS', message: TRANSFER_MESSAGE } };
  }
}
