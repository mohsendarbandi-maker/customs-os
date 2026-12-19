import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleWebRtcIceApi,
  type WebRtcIceDependencies,
  type WebRtcIceEnvironment,
} from './webrtc-ice-api';
import type { AuthD1Database } from './auth-api';

const database = {} as AuthD1Database;
const activeProfile = {
  id: 'user-owner-1',
  organization_id: 'org-primary',
  is_active: true,
};

const makeRequest = (options: {
  method?: string;
  headers?: Record<string, string>;
} = {}) => new Request('https://customs.example/api/webrtc/ice', {
  method: options.method || 'GET',
  headers: options.headers || { 'sec-fetch-site': 'same-origin' },
});

const baseEnv = (): WebRtcIceEnvironment => ({
  CUSTOMS_AUTH_DB: database,
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_ANON_KEY: 'public-anon-key',
});

const okJson = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('WebRTC ICE D1-first authentication', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts a valid D1 cookie session without calling Supabase Auth', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn();
    const request = makeRequest({
      headers: {
        cookie: '__Host-customs_os_session=' + 'a'.repeat(64),
        'sec-fetch-site': 'same-origin',
      },
    });

    const response = await handleWebRtcIceApi(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean; expires_in: number };
    expect(response.status).toBe(200);
    expect(body.iceServers).toHaveLength(1);
    expect(body.iceServers[0].urls).toEqual(['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']);
    expect(body.turn_available).toBe(false);
    expect(body.expires_in).toBe(3600);
    expect(resolver).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('uses the legacy Supabase Auth check only when there is no valid D1 session', async () => {
    const resolver = vi.fn().mockResolvedValue(null);
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) return okJson({ id: 'legacy-user' });
      if (url.includes('/credentials/generate-ice-servers')) {
        return okJson({ iceServers: [{ urls: 'turn:turn.example:3478', username: 'ephemeral', credential: 'ephemeral-secret' }] });
      }
      return okJson({}, 404);
    });
    const request = makeRequest({
      headers: {
        Authorization: 'Bearer legacy-access-token',
        'sec-fetch-site': 'same-origin',
      },
    });
    const env = {
      ...baseEnv(),
      TURN_API_TOKEN_V2: 'worker-only-turn-token',
      TURN_KEY_ID_V2: 'turn-key-1',
    };

    const response = await handleWebRtcIceApi(request, new URL(request.url), env, {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean };
    expect(response.status).toBe(200);
    expect(body.turn_available).toBe(true);
    expect(body.iceServers).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const authHeaders = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(authHeaders.get('Authorization')).toBe('Bearer legacy-access-token');
    expect(authHeaders.get('apikey')).toBe('public-anon-key');
    const turnInit = fetcher.mock.calls[1]?.[1];
    expect(turnInit?.method).toBe('POST');
    expect(new Headers(turnInit?.headers).get('Authorization')).toBe('Bearer worker-only-turn-token');
    expect(String(turnInit?.body)).toBe(JSON.stringify({ ttl: 3600 }));
  });

  it('rejects requests without either a valid D1 session or legacy bearer credentials', async () => {
    const resolver = vi.fn().mockResolvedValue(null);
    const fetcher = vi.fn();
    const request = makeRequest();
    const response = await handleWebRtcIceApi(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'احراز هویت تماس انجام نشد.' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects an invalid legacy bearer before requesting TURN credentials', async () => {
    const resolver = vi.fn().mockResolvedValue(null);
    const fetcher = vi.fn().mockResolvedValue(okJson({ error: 'invalid token' }, 401));
    const request = makeRequest({
      headers: {
        Authorization: 'Bearer expired-token',
        apikey: 'public-anon-key',
        'sec-fetch-site': 'same-origin',
      },
    });
    const response = await handleWebRtcIceApi(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response.status).toBe(401);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects cross-origin calls before checking D1 or Supabase sessions', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn();
    const request = makeRequest({
      headers: {
        origin: 'https://attacker.example',
        'sec-fetch-site': 'cross-site',
      },
    });
    const response = await handleWebRtcIceApi(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response.status).toBe(403);
    expect(resolver).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns STUN servers when TURN responds with a provider error', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn().mockResolvedValue(okJson({ error: 'temporarily unavailable' }, 503));
    const request = makeRequest();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = {
      ...baseEnv(),
      TURN_API_TOKEN_V2: 'worker-only-turn-token',
      TURN_KEY_ID_V2: 'turn-key-1',
    };

    const response = await handleWebRtcIceApi(request, new URL(request.url), env, {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean };
    expect(response.status).toBe(200);
    expect(body.turn_available).toBe(false);
    expect(body.iceServers).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('keeps OPTIONS preflight and method restrictions explicit', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn();
    const options = makeRequest({ method: 'OPTIONS' });
    const optionsResponse = await handleWebRtcIceApi(options, new URL(options.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });
    const post = makeRequest({ method: 'POST' });
    const postResponse = await handleWebRtcIceApi(post, new URL(post.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(optionsResponse.status).toBe(204);
    expect(optionsResponse.headers.get('allow')).toBe('GET, OPTIONS');
    expect(postResponse.status).toBe(405);
    expect(resolver).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('falls back to legacy auth if the D1 session lookup is temporarily unavailable', async () => {
    const resolver = vi.fn().mockRejectedValue(new Error('D1 session lookup unavailable'));
    const fetcher = vi.fn().mockResolvedValue(okJson({ id: 'legacy-user' }));
    const request = makeRequest({
      headers: {
        Authorization: 'Bearer legacy-access-token',
        apikey: 'public-anon-key',
        'sec-fetch-site': 'same-origin',
      },
    });

    const response = await handleWebRtcIceApi(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ turn_available: false, expires_in: 3600 });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
