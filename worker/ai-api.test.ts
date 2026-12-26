import { describe, expect, it, vi } from 'vitest';
import { handleAiApi } from './ai-api';

describe('Cloudflare shipment document extraction', () => {
  it('rejects non-POST requests', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai'), {});
    expect(response.status).toBe(405);
    expect(await response.json()).toMatchObject({ error: 'METHOD_NOT_ALLOWED' });
  });

  it('fails closed when the Workers AI binding is missing', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test', provider: 'cloudflare' }),
    }), {});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'AI_NOT_CONFIGURED' });
  });

  it('requires a document for extraction', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true }),
    }), { AI: { run: async () => ({ response: '{}' }) } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'AI_DOCUMENT_REQUIRED' });
  });

  it('rejects unsupported document MIME types', async () => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true, document_data: 'Zm9v', document_mime_type: 'text/plain' }),
    }), { AI: { run: async () => ({ response: '{}' }) } });
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({ error: 'UNSUPPORTED_DOCUMENT_TYPE' });
  });

  it('rejects unknown provider names before making outbound calls', async () => {
    const run = vi.fn(async () => ({ response: '{}' }));
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test', provider: 'unknown' }),
    }), { AI: { run } });
    expect(response.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({ error: 'AI_PROVIDER_INVALID' });
  });

  it('uses the Workers AI binding for image extraction without an API key', async () => {
    const run = vi.fn(async () => ({
      response: JSON.stringify({ answer: 'بارنامه خوانده شد.', data: { billOfLading: 'BL-123', ownerName: 'شرکت نمونه' } }),
    }));
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extraction: true,
        shipmentExtraction: true,
        provider: 'cloudflare',
        document_data: 'aW1hZ2U=',
        document_mime_type: 'image/jpeg',
        formSchema: [
          { key: 'billOfLading', label: 'شماره بارنامه' },
          { key: 'ownerName', label: 'صاحب کالا' },
        ],
      }),
    }), { AI: { run } });
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
    expect(await response.json()).toMatchObject({
      provider: 'cloudflare',
      status: 'completed',
      persisted: false,
      data: { billOfLading: 'BL-123', ownerName: 'شرکت نمونه' },
    });
  });

  it('accepts multiple PDF page images with Cloudflare AI', async () => {
    const run = vi.fn(async (_model: string, input: Record<string, unknown>) => {
      const messages = input.messages as Array<{ content: Array<{ type: string }> }>;
      expect(messages[0].content.filter(part => part.type === 'image_url')).toHaveLength(2);
      return {
        response: JSON.stringify({
          answer: 'دو صفحه سند بررسی شد.',
          data: { vesselName: 'Caspian Star', voyageNo: 'V-77' },
        }),
      };
    });
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extraction: true,
        shipmentExtraction: true,
        provider: 'cloudflare',
        document_mime_type: 'application/pdf',
        document_images: [
          { data: 'cGFnZTE=', mime_type: 'image/jpeg', page_number: 1 },
          { data: 'cGFnZTI=', mime_type: 'image/jpeg', page_number: 2 },
        ],
        formSchema: [
          { key: 'vesselName', label: 'کشتی' },
          { key: 'voyageNo', label: 'سفر' },
        ],
      }),
    }), { AI: { run } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'completed',
      persisted: false,
      data: { vesselName: 'Caspian Star', voyageNo: 'V-77' },
    });
  });

  it('rejects more than the maximum number of page images', async () => {
    const document_images = Array.from({ length: 13 }, () => ({ data: 'aA==', mime_type: 'image/jpeg' }));
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraction: true, document_images }),
    }), { AI: { run: async () => ({ response: '{}' }) } });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: 'TOO_MANY_DOCUMENT_PAGES' });
  });

  it('uses the Groq vision endpoint and GROQ_API_KEY Secret for JSON extraction', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer groq-test-secret');
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.model).toBe('qwen/qwen3.8-27b');
      expect(body.response_format).toEqual({ type: 'json_object' });
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ answer: 'بارنامه خوانده شد.', data: { billOfLading: 'BL-2026' } }) } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const response = await handleAiApi(new Request('https://customs.test/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          extraction: true,
          shipmentExtraction: true,
          provider: 'groq',
          document_images: [{ data: 'cGFnZQ==', mime_type: 'image/jpeg', page_number: 4 }],
          formSchema: [{ key: 'billOfLading', label: 'شماره بارنامه' }],
        }),
      }), { GROQ_API_KEY: 'groq-test-secret' });
      expect(response.status).toBe(200);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(await response.json()).toMatchObject({
        provider: 'groq',
        status: 'completed',
        data: { billOfLading: 'BL-2026' },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(['grok', 'groq', 'openai', 'gemini'])('requires a server-side credential for %s', async provider => {
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'test', provider }),
    }), {});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'AI_NOT_CONFIGURED' });
  });
});
