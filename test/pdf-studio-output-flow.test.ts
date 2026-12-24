import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/PdfStudioPage.tsx'), 'utf8');

describe('PDF Studio prepared output workflow', () => {
  it('imports PDFs through bounded byte ranges instead of a full blob response', () => {
    expect(source).toContain('type SourcePdfEntry = { file: File; document?: PDFDocument }');
    expect(source).toContain('const chunkSize = 1024 * 1024');
    expect(source).toContain('loadPdfDocumentFromFile(sourceFile)');
    expect(source).toContain('metadataLoaded: false');
    expect(source).not.toContain('getDocument({ url:');
    expect(source).not.toContain('URL.createObjectURL(file)');
    expect(source).not.toContain("new TextDecoder('latin1').decode(new Uint8Array(fileBytes))");
  });

  it('sets PDF.js workerSrc to a same-origin Vite-emitted module-worker URL', () => {
    expect(source).toContain("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
    expect(source).toContain('GlobalWorkerOptions.workerSrc = new URL(pdfJsWorkerAssetUrl, window.location.origin).toString()');
    expect(source).not.toContain('GlobalWorkerOptions.workerPort');
    expect(source).not.toContain('pdf.worker.min.mjs?worker');
  });

  it('bounds mobile PDF preview memory to a 24-page window and revokes off-screen thumbnails', () => {
    expect(source).toContain('const PAGE_PREVIEW_WINDOW_SIZE = 24');
    expect(source).toContain('const visiblePages = useMemo(');
    expect(source).toContain('thumbnailUrls = useRef(new Map<string, string>())');
    expect(source).toContain("canvas.toBlob(resolve, 'image/jpeg', 0.55)");
    expect(source).toContain('URL.revokeObjectURL(url)');
    expect(source).toContain('previewDocument.destroy()');
    expect(source).toContain('LARGE_PDF_NO_AUTO_PREVIEW_BYTES');
    expect(source).toContain('page.metadataSkipped || !page.metadataLoaded');
    expect(source).toContain('loadPdfDocumentFromFile(entry.file)');
    const importWorkflow = source.slice(source.indexOf('const loadFiles'), source.indexOf('const incomingTransferId'));
    expect(importWorkflow).toContain('for (let pageNumber = 1; pageNumber <= previewDocument.numPages; pageNumber += 1)');
    expect(importWorkflow).toContain('metadataLoaded: false');
    expect(importWorkflow).not.toContain('getTextContent()');
    expect(importWorkflow).not.toContain('page.getPage(');
    expect(importWorkflow).not.toContain('getTextContent()');
    expect(importWorkflow).not.toContain('page.render(');
    expect(importWorkflow).not.toContain('canvas.toDataURL(');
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

  it('opens only the selected merge, split, compression or stamp workspace', () => {
    expect(source).toContain('merge: false, split: false, compression: false, stamp: false');
    expect(source).toContain("activeTool === 'merge' && outputTools.merge");
    expect(source).toContain("activeTool === 'split' && outputTools.split");
    expect(source).toContain("activeTool === 'compression' && outputTools.compression");
    expect(source).toContain("activeTool === 'stamp' && outputTools.stamp");
    expect(source).toContain("setOutputTools({ merge: tool === 'merge', split: tool === 'split', compression: tool === 'compression', stamp: tool === 'stamp' })");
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
