import { describe, expect, it } from 'vitest';
import {
  getPdfOcrAssetPaths,
  getPdfOcrWorkerOptions,
  PDF_OCR_WORKER_INIT_TIMEOUT_MS,
} from './pdfOcrWorker';

describe('PDF Studio OCR worker assets', () => {
  it('resolves worker, WASM core and language files to the current site origin', () => {
    const paths = getPdfOcrAssetPaths('https://mobile.darbandicommercial.ir');

    expect(paths.workerPath).toBe('https://mobile.darbandicommercial.ir/ocr/worker.min.js');
    expect(paths.corePath).toBe('https://mobile.darbandicommercial.ir/ocr/');
    expect(paths.langPath).toBe('https://mobile.darbandicommercial.ir/ocr');
    expect(new URL(paths.workerPath).origin).toBe('https://mobile.darbandicommercial.ir');
    expect(new URL(paths.corePath).origin).toBe('https://mobile.darbandicommercial.ir');
    expect(new URL(paths.langPath).origin).toBe('https://mobile.darbandicommercial.ir');

    const options = getPdfOcrWorkerOptions('https://mobile.darbandicommercial.ir');
    expect(options.workerBlobURL).toBe(false);
    expect(options.gzip).toBe(true);
    expect(Object.values(options).every(value => !String(value).includes('cdn.jsdelivr.net'))).toBe(true);
  });

  it('keeps the language directory slash-free and exposes a finite worker initialization limit', () => {
    const paths = getPdfOcrAssetPaths('https://darbandicommercial.ir');

    expect(paths.langPath.endsWith('/')).toBe(false);
    expect(PDF_OCR_WORKER_INIT_TIMEOUT_MS).toBe(60_000);
  });
});
