import { describe, expect, it, vi } from 'vitest';
import { normalizeDocumentText, verifyLocalOcrAssets } from './documentTextExtraction';

describe('document extraction text preparation', () => {
  it('normalizes OCR line endings and whitespace without removing Persian text', () => {
    expect(normalizeDocumentText('  قبض انبار ۱۲۳۴۵\r\n\r\n  وزن خالص  ۴۵۰۰  ')).toBe('قبض انبار ۱۲۳۴۵\n\nوزن خالص ۴۵۰۰');
  });

  it('caps the document context before sending it to the AI provider', () => {
    expect(normalizeDocumentText('a'.repeat(20), 8)).toBe('a'.repeat(8));
  });
  it('checks that the locally hosted Persian and English OCR assets exist before OCR starts', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(new Uint8Array(2048), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    }));
    vi.stubGlobal('window', { location: { origin: 'https://customs.test' } });
    vi.stubGlobal('fetch', fetchMock);
    try {
      await verifyLocalOcrAssets();
      const requestedUrls = fetchMock.mock.calls.map(([url]) => String(url));
      expect(requestedUrls).toContain('https://customs.test/ocr/worker.min.js');
      expect(requestedUrls).toContain('https://customs.test/ocr/fas.traineddata.gz');
      expect(requestedUrls).toContain('https://customs.test/ocr/eng.traineddata.gz');
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

});
