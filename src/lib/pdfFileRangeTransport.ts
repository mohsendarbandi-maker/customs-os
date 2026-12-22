import { getDocument, PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs';

export const PDF_RANGE_CHUNK_SIZE = 64 * 1024;
export const LARGE_PDF_NO_AUTO_PREVIEW_BYTES = 20 * 1024 * 1024;

export class FilePdfRangeTransport extends PDFDataRangeTransport {
  private aborted = false;

  constructor(
    private readonly file: File,
    initialData: Uint8Array = new Uint8Array(0),
  ) {
    super(file.size, initialData, false, file.name);
  }

  requestDataRange(begin: number, end: number): void {
    const start = Math.max(0, Math.floor(begin));
    const stop = Math.min(this.file.size, Math.ceil(end));
    if (this.aborted) return;
    if (stop <= start) {
      this.onDataRange(start, new Uint8Array(0));
      return;
    }

    void this.file.slice(start, stop).arrayBuffer().then((buffer) => {
      if (this.aborted) return;
      const chunk = new Uint8Array(buffer);
      this.onDataRange(start, chunk);
      this.onDataProgress(start + chunk.byteLength, this.file.size);
    }).catch(() => {
      // Return an empty range so PDF.js rejects the malformed/incomplete input
      // instead of leaving a range reader waiting forever.
      if (!this.aborted) this.onDataRange(start, new Uint8Array(0));
    });
  }

  abort(): void {
    this.aborted = true;
  }
}

/**
 * Open a browser File through PDF.js range transport. Only the initial header
 * and requested byte ranges are read; large blob: URLs would otherwise be
 * fetched as a full in-memory response on mobile browsers.
 */
export async function loadPdfDocumentFromFile(file: File, options: { preview?: boolean } = {}) {
  // Keep the first read bounded; never replace this with file.arrayBuffer() or a blob URL.
  const initialLength = Math.min(file.size, PDF_RANGE_CHUNK_SIZE);
  const initialData = new Uint8Array(await file.slice(0, initialLength).arrayBuffer());
  const range = new FilePdfRangeTransport(file, initialData);

  return getDocument({
    range,
    rangeChunkSize: PDF_RANGE_CHUNK_SIZE,
    disableAutoFetch: true,
    disableStream: true,
    ...(options.preview ? {
      canvasMaxAreaInBytes: 16 * 1024 * 1024,
      maxImageSize: 12_000_000,
      isOffscreenCanvasSupported: false,
    } : {}),
  }).promise;
}
