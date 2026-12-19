import { resolveD1AuthProfile, type AuthD1Database } from './auth-api';

export interface WebRtcIceEnvironment {
  CUSTOMS_AUTH_DB?: AuthD1Database;
  TURN_API_TOKEN_V2?: string;
  TURN_KEY_ID_V2?: string;
}

export type WebRtcIceProfileResolver = (
  request: Request,
  database: AuthD1Database,
) => Promise<{ id: string; organization_id: string; is_active: boolean } | null>;

export interface WebRtcIceDependencies {
  resolveD1Profile?: WebRtcIceProfileResolver;
  fetcher?: typeof fetch;
}

interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
  },
});

const isSameOrigin = (request: Request, url: URL): boolean => {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).origin !== url.origin) return false;
    } catch {
      return false;
    }
  }
  return request.headers.get('sec-fetch-site') !== 'cross-site';
};

/**
 * Returns null when there is no usable D1 session so the Worker can continue
 * through its existing compatibility authentication path. This module owns
 * only the native D1 check and temporary ICE credential generation.
 */
export async function handleWebRtcIceD1Api(
  request: Request,
  url: URL,
  env: WebRtcIceEnvironment,
  dependencies: WebRtcIceDependencies = {},
): Promise<Response | null> {
  if (!isSameOrigin(request, url)) {
    return json({ error: 'درخواست تماس از مبدأ نامعتبر پذیرفته نشد.' }, 403);
  }
  if (!env.CUSTOMS_AUTH_DB) return null;

  let authenticated = false;
  try {
    const resolver = dependencies.resolveD1Profile ?? resolveD1AuthProfile;
    const profile = await resolver(request, env.CUSTOMS_AUTH_DB);
    authenticated = Boolean(profile?.id && profile.organization_id && profile.is_active === true);
  } catch {
    // Preserve the established compatibility path during temporary D1 outages.
    return null;
  }
  if (!authenticated) return null;

  const fetcher = dependencies.fetcher ?? fetch;
  const iceServers: IceServer[] = [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
  ];
  let turnAvailable = false;

  if (env.TURN_API_TOKEN_V2 && env.TURN_KEY_ID_V2) {
    try {
      const turnResponse = await fetcher(
        'https://rtc.live.cloudflare.com/v1/turn/keys/' +
          encodeURIComponent(env.TURN_KEY_ID_V2) +
          '/credentials/generate-ice-servers',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + env.TURN_API_TOKEN_V2,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 3600 }),
          signal: AbortSignal.timeout(10000),
        },
      );

      if (turnResponse.ok) {
        const turnData = await turnResponse.json() as { iceServers?: IceServer[] };
        if (Array.isArray(turnData.iceServers)) {
          iceServers.push(...turnData.iceServers);
          turnAvailable = turnData.iceServers.length > 0;
        }
      } else {
        // STUN remains available when TURN credential generation is temporarily unavailable.
        console.error('[WebRTC] TURN credential generation failed:', turnResponse.status);
      }
    } catch {
      return json({ error: 'سرویس ارتباط صوتی در دسترس نیست.' }, 503);
    }
  }

  return json({ iceServers, turn_available: turnAvailable, expires_in: 3600 });
}
