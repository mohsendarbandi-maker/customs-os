import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const scanner = fs.readFileSync(path.join(root, 'src/components/PdfDocumentScanner.tsx'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src/pages/PdfStudioPage.tsx'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'src/lib/documentScanner.worker.ts'), 'utf8');
const state = fs.readFileSync(path.join(root, 'src/lib/scannerState.ts'), 'utf8');
const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const copyAssets = fs.readFileSync(path.join(root, 'scripts/copy-tesseract-assets.mjs'), 'utf8');

describe('PDF Studio smart multi-page document scanner', () => {
  it('uses the existing Add file control and leaves the input mounted outside its menu', () => {
    expect(page).toContain('setAddFileMenuOpen');
    expect(page).toContain('اسکن سند');
    expect(page).toContain('inputRef.current?.click()');
    expect(page).not.toContain('scannerInputRef');
    expect(page).not.toContain('اسکن هوشمند با دوربین');
    expect(page).toContain('await loadFiles([file])');
  });

  it('opens the rear camera in a full-screen portal and has clear file-picker fallback', () => {
    expect(scanner).toContain('createPortal(');
    expect(scanner).toContain('document.body');
    expect(scanner).toContain('navigator.mediaDevices?.getUserMedia');
    expect(scanner).toContain("facingMode: { ideal: cameraFacing }");
    expect(scanner).toContain("height: { ideal: portraitViewport ? 1920 : 1440 }");
    expect(scanner).toContain("aspectRatio: { ideal: portraitViewport ? 3 / 4 : 4 / 3 }");
    expect(scanner).toContain('playsinline');
    expect(scanner).toContain('onSelectFile');
    expect(scanner).toContain('aria-label="فلاش"');
    expect(scanner).toContain('aria-label="حالت خودکار یا دستی"');
    expect(scanner).toContain('aria-label="برش دستی صفحه"');
    expect(scanner).toContain('aria-label="فیلتر تصویر"');
    expect(scanner).toContain('aria-label="صفحات اسکن‌شده"');
    expect(scanner).toContain('aria-label="پایان و ساخت PDF"');
    expect(scanner).not.toContain('preserveAspectRatio="none"');
    expect(scanner).toContain('z-index:2147483000');
    expect(scanner).toContain('height:100dvh');
  });

  it('uses an in-bundle OpenCV Web Worker for frame detection and perspective correction', () => {
    expect(scanner).toContain("new URL('../lib/documentScanner.worker.ts', import.meta.url)");
    expect(worker).toContain("import('@techstark/opencv-js')");
    expect(worker).toContain('cv.findContours');
    expect(worker).toContain('edgeSideCoverage');
    expect(worker).toContain('support.minimum < 0.18');
    expect(worker).toContain('support.average < 0.42');
    expect(worker).toContain('cv.RETR_LIST');
    expect(worker).toContain('ratio > 0.82');
    expect(worker).toContain('src.cols * 0.028');
    expect(scanner).toContain("confidence: response.type === 'detected' ? response.confidence || 0 : 0");
    expect(scanner).toContain("detectionState === 'ready' || detectionState === 'done'");
    expect(scanner).toContain("detectionStateRef.current !== 'ready'");
    expect(worker).toContain('cv.getPerspectiveTransform');
    expect(worker).toContain('cv.warpPerspective');
    expect(worker).toContain('function scanColor');
    expect(worker).toContain('owned[index]?.delete?.()');
    expect(scanner).toContain('480 / Math.max(cropWidth, cropHeight)');
    expect(scanner).toContain('getCoverCrop(video.videoWidth, video.videoHeight');
    expect(scanner).toContain('object-fit:cover');
    expect(scanner).toContain('mapCropQuadToSource(previewCorners, cameraCropRef.current)');
    expect(scanner).toContain('workerBusyRef.current');
    expect(scanner).toContain('width: inputWidth,');
    expect(scanner).toContain('height: inputHeight,');
  });

  it('provides an authenticated AI helper and reversible selected-region text editing', () => {
    expect(scanner).toContain('aria-label="دستیار هوش مصنوعی"');
    expect(scanner).toContain("fetch('/api/ai'");
    expect(scanner).toContain('document_images:');
    expect(scanner).toContain('انتخاب ناحیه با کادر');
    expect(scanner).toContain('applyAiReplacement');
    expect(scanner).toContain('undoAiReplacement');
    expect(scanner).toContain('setAiUndo({ pageId: activePage.id, blob: activePage.outputBlob,');
    expect(scanner).toContain('URL.createObjectURL(editedBlob)');
    expect(scanner).toContain('URL.createObjectURL(aiUndo.blob)');
    expect(page).toContain("enabled: true },");
  });

  it('opens each captured page in a zoomable viewer with source-based color controls', () => {
    expect(scanner).toContain('نمایش بزرگ صفحه اسکن‌شده');
    expect(scanner).toContain('openImageViewer(index)');
    expect(scanner).toContain('aria-label="بزرگ‌نمایی تصویر"');
    expect(scanner).toContain('aria-label="ویرایش رنگ تصویر"');
    expect(scanner).toContain('aria-label={label}');
    expect(scanner).toContain("'روشنایی تصویر'");
    expect(scanner).toContain("'کنتراست تصویر'");
    expect(scanner).toContain("'اشباع رنگ تصویر'");
    expect(scanner).toContain('baseOutputBlob || page.outputBlob');
    expect(scanner).toContain('ویرایش با هوش مصنوعی');
    expect(scanner).toContain('تنظیم چهار گوشه');
  });

  it('hides the PDF Studio status/error toast while the camera portal is open', () => {
    expect(page).toContain('!scannerOpen && (status || error)');
  });

  it('waits for a stable, sharp document and tracks a changed page signature before recapture', () => {
    expect(state).toContain('export function order');
    expect(state).toContain('export function step');
    expect(state).toContain('meanAbsoluteDifference(frame.sig, next.captured) > 14');
    expect(state).toContain('next.since = now');
    expect(state).toContain('(now - next.since) / 900');
  });

  it('keeps the original source for retouching and produces a bounded multi-page A4 PDF', () => {
    expect(scanner).toContain('sourceBlob');
    expect(scanner).toContain('sourceUrl');
    expect(scanner).toContain('sourceBlob:');
    expect(scanner).toContain('processPage');
    expect(scanner).toContain('rotatePage');
    expect(scanner).toContain('movePage');
    expect(scanner).toContain('deletePage');
    expect(scanner).toContain('pdf.addPage([pageWidth, pageHeight])');
    expect(scanner).toContain('MAX_PDF_BYTES = 20 * 1024 * 1024');
    expect(scanner).toContain('1600, 0.76');
    expect(scanner).toContain('1200, 0.66');
    expect(scanner).toContain("id: 'color'");
  });

  it('keeps PDF.js assets same-origin and includes the larger worker chunk in PWA precache', () => {
    expect(page).toContain("GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.compat.mjs';");
    expect(copyAssets).toContain("require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')");
    expect(vite).toContain("optimizeDeps:{include:['@techstark/opencv-js']}");
    expect(vite).toContain('maximumFileSizeToCacheInBytes:24*1024*1024');
    expect(vite).toContain("globPatterns:['**/*.{js,mjs,wasm,css,html,ico,png,svg,woff2}']");
    expect(scanner).toContain("sourceCanvas.width = video.videoWidth");
    expect(scanner).toContain('data-scan-feedback="true"');
  });
});
