import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');

describe('PDF.js compatibility bootstrap', () => {
  it('loads the Promise.withResolvers polyfill before the application module', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const polyfill = fs.readFileSync(path.join(root, 'public/compat/promise-with-resolvers.js'), 'utf8');
    const polyfillIndex = html.indexOf('/compat/promise-with-resolvers.js');
    const applicationIndex = html.indexOf('/src/main.tsx');

    expect(polyfillIndex).toBeGreaterThan(-1);
    expect(applicationIndex).toBeGreaterThan(polyfillIndex);
    expect(polyfill).toContain("typeof Promise.withResolvers === 'function'");
    expect(polyfill).toContain('Promise.withResolvers = function ()');
    expect(polyfill).toContain('return {');
    expect(polyfill).toContain('promise: promise');
    expect(polyfill).toContain('resolve: resolvePromise');
    expect(polyfill).toContain('reject: rejectPromise');
  });

  it('uses the self-hosted same-origin PDF.js worker in Stage 2', () => {
    const page = fs.readFileSync(path.join(root, 'src/pages/PreDeclarationPage.tsx'), 'utf8');
    expect(page).toContain("GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.min.mjs'");
    expect(page).not.toContain("pdf.worker.min.mjs?url");
  });
});
