import { describe, expect, it, vi } from 'vitest';
import {
  handleWebRtcIceD1Api,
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

const makeRequest = (headers: Record<string, string> = {}) =>
  new Request('https://customs.example/api/webrtc/ice', {
    method: 'GET',
    headers: { 'sec-fetch-site': 'same-origin', ...headers },
  });

const baseEnv = (): WebRtcIceEnvironment => ({ CUSTOMS_AUTH_DB: database });

describe('WebRTC ICE D1 session authentication', () => {
  it('returns ICE servers for a valid D1 cookie session without external auth calls', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn();
    const request = makeRequest({
      cookie: '__Host-customs_os_session=' + 'a'.repeat(64),
    });

    const response = await handleWebRtcIceD1Api(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response?.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean; expires_in: number };
    expect(response?.status).toBe(200);
    expect(body.iceServers).toHaveLength(1);
    expect(body.iceServers[0].urls).toEqual(['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']);
    expect(body.turn_available).toBe(false);
    expect(body.expires_in).toBe(3600);
    expect(resolver).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects an absent or invalid D1 session without a legacy auth fallback', async () => {
    const resolver = vi.fn().mockResolvedValue(null);
    const fetcher = vi.fn();
    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), baseEnv(), {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response?.status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects cross-origin calls before checking the D1 session', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const request = makeRequest({
      origin: 'https://attacker.example',
      'sec-fetch-site': 'cross-site',
    });
    const response = await handleWebRtcIceD1Api(request, new URL(request.url), baseEnv(), {
      resolveD1Profile: resolver,
    });

    expect(response?.status).toBe(403);
    expect(resolver).not.toHaveBeenCalled();
  });

  it('fails closed when the D1 session lookup is unavailable', async () => {
    const resolver = vi.fn().mockRejectedValue(new Error('D1 session lookup unavailable'));
    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), baseEnv(), {
      resolveD1Profile: resolver,
    });

    expect(response?.status).toBe(503);
  });

  it('returns STUN servers when TURN responds with a provider error', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'temporarily unavailable' }), { status: 503 }));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const env = {
      ...baseEnv(),
      TURN_API_TOKEN_V2: 'worker-only-turn-token',
      TURN_KEY_ID_V2: 'turn-key-1',
    };

    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), env, {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response?.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean };
    expect(response?.status).toBe(200);
    expect(body.turn_available).toBe(false);
    expect(body.iceServers).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('uses the fixed Worker TURN credential to request one-hour ephemeral ICE servers', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ iceServers: [{ urls: 'turn:turn.example:3478', username: 'ephemeral', credential: 'ephemeral-secret' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const env = {
      ...baseEnv(),
      TURN_API_TOKEN_V2: 'worker-only-turn-token',
      TURN_KEY_ID_V2: 'turn/key-1',
    };

    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), env, {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    const body = await response?.json() as { iceServers: Array<{ urls: string | string[] }>; turn_available: boolean };
    expect(response?.status).toBe(200);
    expect(body.turn_available).toBe(true);
    expect(body.iceServers).toHaveLength(2);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('turn%2Fkey-1');
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe('Bearer worker-only-turn-token');
    expect(String(fetcher.mock.calls[0]?.[1]?.body)).toBe(JSON.stringify({ ttl: 3600 }));
  });

  it('returns a controlled error when TURN credential generation times out or fails', async () => {
    const resolver = vi.fn().mockResolvedValue(activeProfile);
    const fetcher = vi.fn().mockRejectedValue(new Error('network unavailable'));
    const env = {
      ...baseEnv(),
      TURN_API_TOKEN_V2: 'worker-only-turn-token',
      TURN_KEY_ID_V2: 'turn-key-1',
    };
    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), env, {
      resolveD1Profile: resolver,
      fetcher: fetcher as unknown as typeof fetch,
    });

    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({ error: 'سرویس ارتباط صوتی در دسترس نیست.' });
  });

  it('does not use D1 when the binding is absent', async () => {
    const resolver = vi.fn();
    const response = await handleWebRtcIceD1Api(makeRequest(), new URL('https://customs.example/api/webrtc/ice'), {}, {
      resolveD1Profile: resolver,
    } as WebRtcIceDependencies);

    expect(response?.status).toBe(503);
    expect(resolver).not.toHaveBeenCalled();
  });
});
