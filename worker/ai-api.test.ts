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

  it('returns source page evidence only for allowed extraction fields and supplied page images', async () => {
    const run = vi.fn(async (_model: string, input: Record<string, unknown>) => {
      const messages = input.messages as Array<{ content: Array<{ type: string; text?: string }> }>;
      const prompt = messages[0].content.find(part => part.type === 'text')?.text || '';
      expect(prompt).toContain('evidence');
      expect(prompt).toContain('page_number');
      return {
        response: JSON.stringify({
          answer: 'شماره قبض انبار از صفحه سند خوانده شد.',
          data: { warehouseReceiptNo: 'WH-1405-7788', inventedField: 'ignore' },
          evidence: {
            warehouseReceiptNo: { page: 7, quote: 'شماره قبض انبار: WH-1405-7788' },
            inventedField: { page: 7, quote: 'ignore' },
            wrongPage: { page: 8, quote: 'not in this batch' },
          },
        }),
      };
    });
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extraction: true,
        provider: 'cloudflare',
        document_mime_type: 'application/pdf',
        document_images: [
          { data: 'cGFnZTc=', mime_type: 'image/jpeg', page_number: 7 },
        ],
        formSchema: [{ key: 'warehouseReceiptNo', label: 'شماره قبض انبار' }],
      }),
    }), { AI: { run } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'completed',
      data: { warehouseReceiptNo: 'WH-1405-7788' },
      evidence: { warehouseReceiptNo: { page: 7, quote: 'شماره قبض انبار: WH-1405-7788' } },
    });
    const body = await response.clone().json().catch(() => null);
    expect(body).toBeTruthy();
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
