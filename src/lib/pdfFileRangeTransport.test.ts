import { describe, expect, it } from 'vitest';
import { FilePdfRangeTransport, LARGE_PDF_NO_AUTO_PREVIEW_BYTES, PDF_RANGE_CHUNK_SIZE } from './pdfFileRangeTransport';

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
    expect(result.bytes.byteLength).toBeLessThan(source.byteLength / 1000);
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
