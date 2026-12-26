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

  it('loads the Promise compatibility layer inside both PDF.js page and worker runtimes', () => {
    const page = fs.readFileSync(path.join(root, 'src/pages/PreDeclarationPage.tsx'), 'utf8');
    const pdfStudio = fs.readFileSync(path.join(root, 'src/pages/PdfStudioPage.tsx'), 'utf8');
    const assetBuilder = fs.readFileSync(path.join(root, 'scripts/copy-tesseract-assets.mjs'), 'utf8');

    expect(page).toContain("GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.compat.mjs'");
    expect(pdfStudio).toContain("GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.compat.mjs';");
    expect(page).not.toContain("pdf.worker.min.mjs?url");
    expect(assetBuilder).toContain("pdf.worker.compat.mjs");
    expect(assetBuilder).toContain("import '../compat/promise-with-resolvers.js';");
    expect(assetBuilder).toContain("import './pdf.worker.min.mjs';");
    expect(assetBuilder).toContain("writeFile(path.join(pdfWorkerDestination,'pdf.worker.compat.mjs'),compatibilityWorker,'utf8')");
  });
});
