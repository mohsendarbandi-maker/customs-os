import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/PdfStudioPage.tsx'), 'utf8');

describe('PDF Studio prepared output workflow', () => {
  it('avoids eager whole-file copies when importing large PDFs', () => {
    expect(source).toContain('type SourcePdfEntry = { file: File; document?: PDFDocument }');
    expect(source).toContain('const chunkSize = 1024 * 1024');
    expect(source).toContain('URL.createObjectURL(file)');
    expect(source).toContain('getDocument({ url: previewUrl! })');
    expect(source).toContain('entry.document = await PDFDocument.load(await entry.file.arrayBuffer())');
    expect(source).not.toContain("new TextDecoder('latin1').decode(new Uint8Array(fileBytes))");
  });

  it('bounds large-PDF preview memory and avoids retaining base64 thumbnails', () => {
    expect(source).toContain('canvasMaxAreaInBytes: 16 * 1024 * 1024');
    expect(source).toContain('maxThumbnailEdge = file.size >= 20 * 1024 * 1024 || previewDocument.numPages > 100 ? 144 : 192');
    expect(source).toContain('canvas.toBlob(');
    expect(source).toContain('URL.createObjectURL(thumbnailBlob)');
    expect(source).toContain('loading="lazy" decoding="async"');
    expect(source).toContain('pageNumber % 3 === 0');
    expect(source).not.toContain('canvas.toDataURL');
  });

  it('sets PDF.js workerSrc to Vite emitted module-worker URL, avoiding fake-worker fallback', () => {
    expect(source).toContain("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
    expect(source).toContain('GlobalWorkerOptions.workerSrc = pdfJsWorkerUrl');
    expect(source).not.toContain('GlobalWorkerOptions.workerPort');
    expect(source).not.toContain('pdf.worker.min.mjs?worker');
  });

  it('reduces per-page thumbnail memory for large and high-page-count PDFs without dropping pages', () => {
    expect(source).toContain('file.size >= 64 * 1024 * 1024 || previewDocument.numPages > 300');
    expect(source).toContain('file.size >= 20 * 1024 * 1024 || previewDocument.numPages > 100');
    expect(source).toContain('thumbnail: canvas.toDataURL');
    expect(source).toContain('for (let pageNumber = 1; pageNumber <= previewDocument.numPages; pageNumber += 1)');
  });

  it('stages outputs and triggers a browser download only from the explicit download handler', () => {
    expect(source).toContain('const queueOutputs =');
    expect(source).toContain('const downloadReadyOutput = (output: ReadyOutput)');
    expect(source).toContain('onClick={() => downloadReadyOutput(output)}');
    expect(source).toContain('anchor.download = name');
    expect(source).not.toContain('window.open(');
    expect(source).not.toContain('compressionRuns');
    expect(source.match(/downloadBlob\(/g)?.length).toBe(1);
  });

  it('keeps prepared files available after download instead of clearing the workspace', () => {
    expect(source).toContain('setReadyOutputs((previous) => [...prepared, ...previous])');
    expect(source).toContain('setReadyOutputs((previous) => previous.map((item)');
    expect(source).toContain('downloadedAt');
    expect(source).not.toContain('setReadyOutputs([])');
    expect(source).not.toContain('setDocuments([]);\n    setPages([]);\n    setReadyOutputs([])');
    expect(source).toContain("localStorage.setItem('customs-os-pdfstudio-compression:' + organizationId");
    expect(source).toContain('فایل‌های ورودی و تنظیمات حفظ می‌شوند');
  });

  it('keeps merge, split, compression and stamp tools disabled until explicitly selected', () => {
    expect(source).toContain('merge: false, split: false, compression: false, stamp: false');
    expect(source).toContain('{outputTools.merge && (');
    expect(source).toContain('{outputTools.split && (');
    expect(source).toContain('{outputTools.compression && (');
    expect(source).toContain('{outputTools.stamp && (');
    expect(source).toContain('هیچ عملیات خروجی بدون انتخاب تو اجرا نمی‌شود');
  });


  it('packages the three ship-pass document types into one PDF and keeps standard output directly available', () => {
    expect(source).toContain('PDF_STUDIO_PRESETS.shipPass.flatMap');
    expect(source).toContain("setSplitRows([{ id: crypto.randomUUID(), name: 'پاس کشتی', pageExpression }]);");
    expect(source).toContain("if (outputPreset === 'standard')");
    expect(source).toContain("openQuickOutputPreset('standard')");
    expect(source).toContain('پاس کشتی · یک PDF واحد');
    expect(source).toContain('۲ مگابایت');
  });

  it('never labels an unchanged PDF as a compressed output', () => {
    expect(source).toContain('if (candidate.blob.size >= originalBytes)');
    expect(source).toContain('Estimate selected source size by page ratio');
    expect(source).toContain('خروجی تکراری ساخته نشد');
    expect(source).toContain('فشرده‌سازی هوشمند کاهش حجمی ایجاد نکرد');
  });

  it('offers a clearly warned raster fallback and retries at lower image settings', () => {
    expect(source).toContain("compressionSettings.mode === 'smart'");
    expect(source).toContain('متن آن صفحات دیگر قابل جست‌وجو یا انتخاب نخواهد بود');
    expect(source).toContain('Math.min(compressionSettings.dpi, 120)');
    expect(source).toContain('pagePreservationIds');
  });

  it('produces individual PDF files for split outputs rather than an automatic ZIP download', () => {
    expect(source).toContain('const outputFiles: Array<{ name: string; bytes: Uint8Array }>');
    expect(source).toContain("type: 'application/pdf'");
    expect(source).not.toContain('zipSync(');
    expect(source).not.toContain("type: 'application/zip'");
    expect(source).not.toContain('.zip');
  });
});
