import { resolveD1AuthProfile, type AuthD1Database } from './auth-api';

export interface WebRtcIceEnvironment {
  CUSTOMS_AUTH_DB?: AuthD1Database;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY?: string;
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
 * WebRTC ICE configuration is authenticated against the native D1 session first.
 * The Supabase Auth check remains a compatibility fallback for users whose
 * voice-call signaling still runs with a legacy Supabase session. Once the
 * signaling transport is migrated, that fallback can be removed separately.
 */
export async function handleWebRtcIceApi(
  request: Request,
  url: URL,
  env: WebRtcIceEnvironment,
  dependencies: WebRtcIceDependencies = {},
): Promise<Response> {
  if (!isSameOrigin(request, url)) return json({ error: 'درخواست تماس از مبدأ نامعتبر پذیرفته نشد.' }, 403);

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { Allow: 'GET, OPTIONS', 'Cache-Control': 'no-store' },
    });
  }
  if (request.method !== 'GET') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const fetcher = dependencies.fetcher ?? fetch;
  let authenticatedByD1 = false;

  if (env.CUSTOMS_AUTH_DB) {
    try {
      const resolver = dependencies.resolveD1Profile ?? resolveD1AuthProfile;
      const profile = await resolver(request, env.CUSTOMS_AUTH_DB);
      authenticatedByD1 = Boolean(
        profile?.id && profile.organization_id && profile.is_active === true,
      );
    } catch {
      // Preserve the established legacy session path during the staged cutover.
      authenticatedByD1 = false;
    }
  }

  if (!authenticatedByD1) {
    const authorization = request.headers.get('Authorization') || '';
    const apikey = request.headers.get('apikey') || env.SUPABASE_ANON_KEY || '';
    if (!authorization || !apikey || !env.SUPABASE_URL) {
      return json({ error: 'احراز هویت تماس انجام نشد.' }, 401);
    }

    let authCheck: Response;
    try {
      authCheck = await fetcher(env.SUPABASE_URL.replace(/\/$/, '') + '/auth/v1/user', {
        headers: { Authorization: authorization, apikey },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return json({ error: 'سرویس احراز هویت تماس در دسترس نیست.' }, 503);
    }
    if (!authCheck.ok) return json({ error: 'نشست کاربر معتبر نیست.' }, 401);
  }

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
