import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { FilePdfRangeTransport, LARGE_PDF_NO_AUTO_PREVIEW_BYTES, PDF_RANGE_CHUNK_SIZE, loadPdfDocumentFromFile } from './pdfFileRangeTransport';

describe('PDF file range transport', () => {
  it('reads only the requested byte interval from a large file', async () => {
    const fileLength = 40 * 1024 * 1024;
    const requested: Array<[number, number]> = [];
    const file = {
      name: 'large-scan.pdf',
      size: fileLength,
      slice(start: number, end: number) {
        requested.push([start, end]);
        const chunk = Uint8Array.from({ length: end - start }, (_, index) => (start + index) % 251);
        return new Blob([chunk]);
      },
    } as unknown as File;
    const transport = new FilePdfRangeTransport(file);
    const received = new Promise<{ begin: number; bytes: Uint8Array }>((resolve) => {
      transport.onDataRange = (begin, chunk) => resolve({ begin, bytes: chunk || new Uint8Array(0) });
    });

    transport.requestDataRange(7 * 1024 * 1024, 7 * 1024 * 1024 + 4096);
    const result = await received;

    expect(result.begin).toBe(7 * 1024 * 1024);
    expect(result.bytes.byteLength).toBe(4096);
    expect(result.bytes[0]).toBe(result.begin % 251);
    expect(result.bytes[4095]).toBe((result.begin + 4095) % 251);
    expect(requested).toEqual([[result.begin, result.begin + 4096]]);
    expect(result.bytes.byteLength).toBeLessThan(fileLength / 1000);
  });

  it('uses small range chunks and suppresses automatic raster previews for large PDFs', () => {
    expect(PDF_RANGE_CHUNK_SIZE).toBe(64 * 1024);
    expect(LARGE_PDF_NO_AUTO_PREVIEW_BYTES).toBe(20 * 1024 * 1024);
  });

  it('does not deliver pending data after the transport is aborted', async () => {
    const file = {
      name: 'cancelled.pdf',
      size: 4,
      slice: () => new Blob([new Uint8Array([1, 2, 3, 4])]),
    } as unknown as File;
    const transport = new FilePdfRangeTransport(file);
    let delivered = false;
    transport.onDataRange = () => { delivered = true; };
    transport.abort();
    transport.requestDataRange(0, 4);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(delivered).toBe(false);
  });
});


describe('PDF.js large-file integration', () => {
  it('opens a 40 MiB PDF using bounded file slices without reading the whole source', async () => {
    const source = await PDFDocument.create();
    source.addPage([612, 792]);
    const compactPdf = await source.save();
    const marker = new TextEncoder().encode('startxref');
    let markerIndex = -1;
    outer: for (let i = compactPdf.length - marker.length; i >= 0; i -= 1) {
      for (let j = 0; j < marker.length; j += 1) {
        if (compactPdf[i + j] !== marker[j]) continue outer;
      }
      markerIndex = i;
      break;
    }
    expect(markerIndex).toBeGreaterThan(0);

    // Add legal PDF whitespace before startxref. The xref offsets remain valid,
    // while the physical file is large enough to reproduce the mobile import path.
    const padding = new Uint8Array(40 * 1024 * 1024);
    padding.fill(0x20);
    const largePdf = new Uint8Array(compactPdf.length + padding.length);
    largePdf.set(compactPdf.subarray(0, markerIndex), 0);
    largePdf.set(padding, markerIndex);
    largePdf.set(compactPdf.subarray(markerIndex), markerIndex + padding.length);

    let bytesRead = 0;
    const file = {
      name: 'large-40mb-range-test.pdf',
      size: largePdf.byteLength,
      slice(start = 0, end = largePdf.byteLength) {
        const from = Math.max(0, start);
        const to = Math.min(largePdf.byteLength, end);
        bytesRead += Math.max(0, to - from);
        return new Blob([largePdf.subarray(from, to)]);
      },
    } as unknown as File;

    const document = await loadPdfDocumentFromFile(file);
    try {
      expect(document.numPages).toBe(1);
      expect(bytesRead).toBeLessThan(1024 * 1024);
      expect(bytesRead).toBeLessThan(file.size / 20);
    } finally {
      await document.destroy();
    }
  }, 30_000);
});
