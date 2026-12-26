
type EdgeError = { message: string };
type EdgeResponse<T = any> = { data: T | null; error: EdgeError | null };
type EdgeInvokeOptions = { body?: Record<string, unknown> };


const jsonMessage = (value: unknown): string => {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'object') {
    const record = value as { error?: unknown; message?: unknown; details?: unknown };
    const primary = record.error ?? record.message ?? record.details;
    if (typeof primary === 'string' && primary.trim()) return primary.trim();
    try { return JSON.stringify(value); } catch { return ''; }
  }
  return String(value);
};

const readResponse = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  if (!text.trim()) return null;
  try { return JSON.parse(text); } catch { return text; }
};

const proxyEndpoint = (name: string) => `/api/edge/${encodeURIComponent(name)}`;

async function request<T>(endpoint: string, body: Record<string, unknown>): Promise<EdgeResponse<T>> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 60000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    const payload = await readResponse(response);
    if (!response.ok) throw new Error(jsonMessage(payload) || `${response.status} ${response.statusText}`);
    if (payload && typeof payload === 'object' && 'error' in payload) {
      const message = jsonMessage(payload);
      if (message) throw new Error(message);
    }
    return { data: payload as T, error: null };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('پاسخ سرویس بیش از ۶۰ ثانیه طول کشید.');
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function invokeEdgeFunction<T = any>(
  name: string,
  { body = {} }: EdgeInvokeOptions = {},
): Promise<EdgeResponse<T>> {
  if (!name || !/^[a-z0-9-]+$/i.test(name)) throw new Error('نام Edge Function نامعتبر است.');

  // All legacy edge-function requests stay on the same-origin Worker.
  // Retired routes return 410; this client never contacts a Supabase host.
  const endpoint = proxyEndpoint(name);
  try {
    return await request<T>(endpoint, body);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`اتصال به سرویس «${name}» از مسیر امن Cloudflare ناموفق بود. ${detail}`);
  }
}
