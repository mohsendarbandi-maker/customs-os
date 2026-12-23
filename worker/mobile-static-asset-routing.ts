export interface StaticAssetBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

const isUsableStaticAsset = (pathname: string, response: Response): boolean => {
  if (!response.ok) return false;
  const contentType = response.headers.get('content-type') || '';
  if (/text\/html/i.test(contentType)) return false;
  if (/\.(?:js|mjs)$/i.test(pathname)) return /(?:java|ecma)script/i.test(contentType);
  if (/\.css$/i.test(pathname)) return /text\/css/i.test(contentType);
  return true;
};

/**
 * The mobile hostname can reach a different static-assets route than the
 * primary hostname. If its local ASSETS lookup is not a real static asset,
 * retry the exact fingerprinted path through the canonical primary hostname.
 * The primary request is handled by the same Worker and its ASSETS binding.
 */
export async function fetchMobileStaticAssetWithCanonicalFallback(
  request: Request,
  assetRequest: Request,
  assets: StaticAssetBinding,
  fallbackFetch: typeof fetch = fetch,
): Promise<Response> {
  const initial = await assets.fetch(assetRequest);
  const url = new URL(request.url);
  if (url.hostname.toLowerCase() !== 'mobile.darbandicommercial.ir' ||
      isUsableStaticAsset(url.pathname, initial)) {
    return initial;
  }

  const canonical = new URL(url.toString());
  canonical.protocol = 'https:';
  canonical.hostname = 'darbandicommercial.ir';
  canonical.port = '';
  const headers = new Headers(request.headers);
  headers.delete('host');
  const canonicalRequest = new Request(canonical.toString(), {
    method: request.method,
    headers,
    redirect: request.redirect,
  });
  const fallback = await fallbackFetch(canonicalRequest);
  return isUsableStaticAsset(url.pathname, fallback) ? fallback : initial;
}
