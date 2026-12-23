import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker/index.ts'), 'utf8');

describe('static asset cache headers', () => {
  it('gives fingerprinted assets long immutable browser caching', () => {
    expect(worker).toContain("finalHeaders.set('Cache-Control', 'public, max-age=31536000, immutable')");
    expect(worker).toContain("url.pathname.startsWith('/assets/')");
  });

  it('keeps the HTML shell explicitly no-cache in Worker and static asset responses', () => {
    const headers = fs.readFileSync(path.join(root, 'public/_headers'), 'utf8');
    expect(worker).toContain("headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate')");
    expect(worker).toContain("headers.set('CDN-Cache-Control', 'no-store')");
    expect(worker).toContain("headers.set('Cloudflare-CDN-Cache-Control', 'no-store')");
    expect(headers).toContain('/index.html\n  Cache-Control: no-cache, no-store, must-revalidate');
    expect(headers).toContain('/\n  Cache-Control: no-cache, no-store, must-revalidate');
  });

  it('uses pathname-only neutral ASSETS URLs for mobile assets without changing the browser URL', () => {
    expect(worker).toContain("const assetsOrigin = 'https://assets.local'");
    expect(worker).toContain("url.hostname.toLowerCase() === 'mobile.darbandicommercial.ir'");
    expect(worker).toContain('new URL(url.pathname + url.search, assetsOrigin)');
    expect(worker).toContain("new URL('/__builds/' + encodeURIComponent(BUILD_SIGNATURE) + '/index.html', assetsOrigin)");
    expect(worker).toContain('env.ASSETS.fetch(assetRequest)');
    expect(worker).not.toContain("assetBase.hostname = 'darbandicommercial.ir'");
    expect(worker).not.toContain("assetHeaders.delete('host')");
    expect(worker).not.toContain("assetBase.hostname = 'customs.mohsen-darbandi.workers.dev'");
  });

  it('strips the incoming Host header before retrying a missing mobile static asset on the Worker hostname', () => {
    expect(worker).toContain('const fallbackHeaders = new Headers(request.headers)');
    expect(worker).toContain("fallbackHeaders.delete('host')");
    expect(worker).toContain('new Request(canonical.toString(), {');
    expect(worker).toContain('headers: fallbackHeaders');
  });

  it('keeps the HTML shell and authenticated APIs outside the static asset cache policy', () => {
    expect(worker).toContain("headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate')");
    expect(worker).toContain("url.pathname.startsWith('/api/')");
    expect(worker).toContain("url.pathname.startsWith('/storage/')");
  });
});
