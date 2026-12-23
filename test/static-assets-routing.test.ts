import { describe, expect, it } from 'vitest';
import { fetchMobileStaticAssetWithCanonicalFallback } from '../worker/mobile-static-asset-routing';
import fs from 'node:fs';
import path from 'node:path';

const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../wrangler.jsonc'), 'utf8'));
const workerSource = fs.readFileSync(path.resolve(__dirname, '../worker/index.ts'), 'utf8');

describe('Cloudflare static asset routing', () => {
  it('routes fingerprinted static assets through the Worker for mobile-origin remapping', () => {
    const workerFirst = config.assets.run_worker_first as string[];
    expect(workerFirst).toContain('/assets/*');
    expect(config.assets.directory).toBe('./dist');
    expect(config.assets.binding).toBe('ASSETS');
    expect(workerSource).toContain("assetBase.hostname = 'darbandicommercial.ir'");
    expect(workerSource).toContain("assetHeaders.delete('host')");
    expect(workerSource).toContain('env.ASSETS.fetch(assetRequest)');
  });

  it('keeps API, authentication bridge and app navigation on the Worker-first path', () => {
    const workerFirst = config.assets.run_worker_first as string[];
    expect(workerFirst).toContain('/api/*');
    expect(workerFirst).toContain('/auth/*');
    expect(workerFirst).toContain('/__auth-bridge.html');
    expect(workerFirst).toContain('/');
    expect(config.assets.not_found_handling).toBe('single-page-application');
  });
  it('retries a missing mobile-host asset through the canonical primary host', async () => {
    const original = new Response('<!doctype html>', { status: 404, headers: { 'content-type': 'text/html' } });
    let fallbackUrl = '';
    let fallbackHostHeader: string | null = 'not-called';
    const result = await fetchMobileStaticAssetWithCanonicalFallback(
      new Request('https://mobile.darbandicommercial.ir/assets/index-abc.js', { headers: { 'user-agent': 'iPhone' } }),
      new Request('https://darbandicommercial.ir/assets/index-abc.js', { headers: { 'user-agent': 'iPhone' } }),
      { fetch: async () => original },
      async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        fallbackUrl = request.url;
        fallbackHostHeader = request.headers.get('host');
        return new Response('window.appReady = true;', { status: 200, headers: { 'content-type': 'application/javascript; charset=utf-8' } });
      },
    );
    expect(fallbackUrl).toBe('https://darbandicommercial.ir/assets/index-abc.js');
    expect(fallbackHostHeader).toBeNull();
    expect(result.status).toBe(200);
    expect(result.headers.get('content-type')).toContain('javascript');
    expect(await result.text()).toContain('appReady');
  });

  it('does not use the canonical fallback when mobile ASSETS already returns JavaScript', async () => {
    let fallbackCalls = 0;
    const result = await fetchMobileStaticAssetWithCanonicalFallback(
      new Request('https://mobile.darbandicommercial.ir/assets/index-abc.js'),
      new Request('https://darbandicommercial.ir/assets/index-abc.js'),
      { fetch: async () => new Response('ok', { status: 200, headers: { 'content-type': 'application/javascript' } }) },
      async () => { fallbackCalls += 1; return new Response('fallback'); },
    );
    expect(result.status).toBe(200);
    expect(fallbackCalls).toBe(0);
  });

  it('never accepts an HTML fallback as a JavaScript asset', async () => {
    const result = await fetchMobileStaticAssetWithCanonicalFallback(
      new Request('https://mobile.darbandicommercial.ir/assets/index-abc.js'),
      new Request('https://darbandicommercial.ir/assets/index-abc.js'),
      { fetch: async () => new Response('<html/>', { status: 200, headers: { 'content-type': 'text/html' } }) },
      async () => new Response('<html/>', { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    expect(result.headers.get('content-type')).toContain('html');
  });

});
