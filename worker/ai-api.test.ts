import { describe, expect, it } from 'vitest';
import { handleAiApi } from './ai-api';

describe('Cloudflare Gemini API route', () => {
  it('rejects non-POST requests', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai'), {});
    expect(response.status).toBe(405);
    expect(await response.json()).toMatchObject({ error: 'METHOD_NOT_ALLOWED' });
  });

  it('fails closed when the Worker secret is absent', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test' }),
    }), {});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'AI_NOT_CONFIGURED' });
  });

  it('requires a document for extraction', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true }),
    }), { GEMINI_API_KEY: 'test-only' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'AI_DOCUMENT_REQUIRED' });
  });

  it('rejects unsupported document MIME types', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true, document_data: 'Zm9v', document_mime_type: 'text/plain' }),
    }), { GEMINI_API_KEY: 'test-only' });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: 'UNSUPPORTED_DOCUMENT_TYPE' });
  });
});
