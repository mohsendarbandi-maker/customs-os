import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../wrangler.jsonc'), 'utf8'));

describe('Cloudflare static asset routing', () => {
  it('lets Cloudflare serve matching fingerprinted assets before invoking the Worker', () => {
    const workerFirst = config.assets.run_worker_first as string[];
    expect(workerFirst).not.toContain('/assets/*');
    expect(config.assets.directory).toBe('./dist');
    expect(config.assets.binding).toBe('ASSETS');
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
