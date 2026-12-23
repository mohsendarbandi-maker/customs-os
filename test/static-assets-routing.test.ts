import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../wrangler.jsonc'), 'utf8'));
const workerSource = fs.readFileSync(path.resolve(__dirname, '../worker/index.ts'), 'utf8');
const productionWorkflow = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/deploy-production.yml'), 'utf8');

describe('Cloudflare static asset routing', () => {
  it('routes fingerprinted static assets through the Worker using path-only ASSETS lookups', () => {
    const workerFirst = config.assets.run_worker_first as string[];
    expect(workerFirst).toContain('/assets/*');
    expect(config.assets.directory).toBe('./dist');
    expect(config.assets.binding).toBe('ASSETS');
    expect(workerSource).toContain("const assetsOrigin = 'https://assets.local'");
    expect(workerSource).toContain('new URL(url.pathname + url.search, assetsOrigin)');
    expect(workerSource).toContain("new URL('/__builds/' + encodeURIComponent(BUILD_SIGNATURE) + '/index.html', assetsOrigin)");
    expect(workerSource).not.toContain("assetBase.hostname = 'darbandicommercial.ir'");
    expect(workerSource).not.toContain("assetHeaders.delete('host')");
    expect(workerSource).toContain('env.ASSETS.fetch(assetRequest)');
  });

  it('extracts the mobile module path from the module script tag independent of attribute order', () => {
    expect(productionWorkflow).toContain('mobile_script_tag="$(grep -oE');
    expect(productionWorkflow).toContain("grep -E 'type=\"module\"'");
    expect(productionWorkflow).toContain(String.raw`sed -nE 's/.*src="([^"]+)".*/\1/p'`);
    expect(productionWorkflow).toContain('if [ -z "$mobile_script_src" ]; then');
    expect(productionWorkflow).not.toContain(String.raw`src="\\([^"]*\\)".*/\\1/p'`);
  });

  it('keeps optional Cloudflare redirect diagnostics non-blocking when API reads time out', () => {
    expect(productionWorkflow).toContain('"${api}/zones" || true)');
    expect(productionWorkflow).toContain('"${api}/zones/${zone_id}/rulesets" || true)');
    expect(productionWorkflow).toContain('"${api}/zones/${zone_id}/rulesets/${ruleset_id}" || true)');
    expect(productionWorkflow).toContain('"${api}/zones/${zone_id}/pagerules" || true)');
  });

  it('keeps API, authentication bridge and app navigation on the Worker-first path', () => {
    const workerFirst = config.assets.run_worker_first as string[];
    expect(workerFirst).toContain('/api/*');
    expect(workerFirst).toContain('/auth/*');
    expect(workerFirst).toContain('/__auth-bridge.html');
    expect(workerFirst).toContain('/');
    expect(config.assets.not_found_handling).toBe('single-page-application');
  });
});
