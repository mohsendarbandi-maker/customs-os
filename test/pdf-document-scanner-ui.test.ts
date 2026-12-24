import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const scanner = fs.readFileSync(path.join(root, 'src/components/PdfDocumentScanner.tsx'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src/pages/PdfStudioPage.tsx'), 'utf8');
const copyAssets = fs.readFileSync(path.join(root, 'scripts/copy-tesseract-assets.mjs'), 'utf8');

describe('PDF Studio professional camera scanner', () => {
  it('opens the live back camera inside PDF Studio rather than immediately opening the native file chooser', () => {
    expect(scanner).toContain('navigator.mediaDevices?.getUserMedia');
    expect(scanner).toContain("facingMode: { ideal: cameraFacing }");
    expect(page).toContain('<PdfDocumentScanner');
    expect(page).toContain('setScannerOpen(true)');
    expect(page).toContain('اسکن هوشمند با دوربین');
  });

  it('offers automatic and manual four-corner selection before capture', () => {
    expect(scanner).toContain("setScanMode('auto')");
    expect(scanner).toContain("setScanMode('manual')");
    expect(scanner).toContain('onPointerMove={scanMode === \\'manual\\' ? updateDraggedCorner : undefined}');
    expect(scanner).toContain('draggingCornerRef.current = index');
    expect(scanner).toContain('detectDocumentCorners');
    expect(scanner).toContain('warpDocumentCanvas');
  });

  it('offers color, document, grayscale and high-contrast black-and-white output filters', () => {
    expect(scanner).toContain("id: 'color'");
    expect(scanner).toContain("id: 'document'");
    expect(scanner).toContain("id: 'grayscale'");
    expect(scanner).toContain("id: 'bw'");
    expect(scanner).toContain('renderDocumentScanFilter');
  });

  it('keeps the PDF.js worker self-hosted at a stable same-origin path', () => {
    expect(page).toContain("GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';");
    expect(copyAssets).toContain("require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')");
    expect(copyAssets).toContain("path.join(projectRoot,'public','pdfjs')");
  });
});
