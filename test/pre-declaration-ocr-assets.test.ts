import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(__dirname,'..');
const extractor=fs.readFileSync(path.join(root,'src/lib/documentTextExtraction.ts'),'utf8');
const assetScript=fs.readFileSync(path.join(root,'scripts/copy-tesseract-assets.mjs'),'utf8');
const serviceWorker=fs.readFileSync(path.join(root,'src/sw.ts'),'utf8');

describe('self-hosted Persian and English OCR runtime',()=>{
  it('loads OCR worker, core and language data from the same origin',()=>{
    expect(extractor).toContain("new URL('/ocr/worker.min.js', window.location.origin)");
    expect(extractor).toContain('langPath: ocrAssetBase');
    expect(extractor).toContain('corePath: ocrAssetBase');
    expect(extractor).not.toContain('cdn.jsdelivr.net');
    expect(extractor).not.toContain('tessdata.projectnaptha.com');
  });

  it('copies the worker, all supported WASM variants and the Persian/English trained data',()=>{
    expect(assetScript).toContain("path.join(tesseractRoot,'dist','worker.min.js')");
    for(const name of [
      'tesseract-core.wasm.js','tesseract-core.wasm',
      'tesseract-core-simd.wasm.js','tesseract-core-simd.wasm',
      'tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm',
      'tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm',
    ]) expect(assetScript).toContain(name);
    expect(assetScript).toContain("@tesseract.js-data/'+lang");
    expect(assetScript).toContain('4.0.0_best_int');
    expect(assetScript).toContain('eng.traineddata.gz');
    expect(assetScript).toContain('fas.traineddata.gz');
  });

  it('caches same-origin OCR assets for repeat and offline extraction',()=>{
    expect(serviceWorker).toContain("cacheName:'customs-os-ocr-v1'");
    expect(serviceWorker).toContain("url.pathname.startsWith('/ocr/')");
    expect(serviceWorker).toContain('new CacheFirst');
  });
});
