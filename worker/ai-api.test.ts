import { describe, expect, it } from 'vitest';
import { handleAiApi } from './ai-api';

describe('multi-provider Cloudflare AI route', () => {
  it('rejects non-POST requests', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai'), {});
    expect(response.status).toBe(405);
    expect(await response.json()).toMatchObject({ error: 'METHOD_NOT_ALLOWED' });
  });

  it('fails closed when the default Workers AI binding is absent', async () => {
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
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ error: 'UNSUPPORTED_DOCUMENT_TYPE' });
  });

  it('rejects unknown provider names before making outbound calls', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test', provider: 'unknown' }),
    }), {});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'AI_PROVIDER_INVALID' });
  });

  it('uses the Workers AI binding without requiring an API key', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'سلام', provider: 'cloudflare' }),
    }), { AI: { run: async () => ({ response: 'سلام، چطور می‌توانم کمک کنم؟' }) } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ provider: 'cloudflare', status: 'completed', persisted: false });
  });

  it('reports PDF incompatibility for image-only providers', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true, document_data: 'JVBERi0x', document_mime_type: 'application/pdf', provider: 'cloudflare' }),
    }), { AI: { run: async () => ({ response: '{}' }) } });
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ error: 'AI_DOCUMENT_UNSUPPORTED' });
  });

  it.each(['grok', 'openai', 'gemini'])('requires a server-side credential for %s', async provider => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test', provider }),
    }), {});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'AI_NOT_CONFIGURED' });
  });

});
