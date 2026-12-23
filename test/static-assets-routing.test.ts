import { describe, expect, it } from 'vitest';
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
});
