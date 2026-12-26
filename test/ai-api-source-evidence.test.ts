import { describe, expect, it, vi } from 'vitest';
import { handleAiApi } from '../worker/ai-api';

describe('AI extraction source attribution', () => {
  it('returns only schema-approved field values with page-numbered verbatim source quotes', async () => {
    const modelOutput = JSON.stringify({
      answer: 'شماره قبض انبار از صفحه چهار خوانده شد.',
      data: {
        warehouseReceiptNo: 'WH-81',
        grossWeight: '2500',
        unknownField: 'SHOULD_NOT_ESCAPE',
      },
      evidence: {
        warehouseReceiptNo: { page_number: 4, quote: 'شماره قبض انبار: WH-81' },
        grossWeight: { page_number: 0, quote: 'وزن ناخالص ۲۵۰۰' },
        unknownField: { page_number: 2, quote: 'untrusted' },
      },
    });
    let capturedInput: Record<string, unknown> | null = null;
    const run = vi.fn(async (_model: string, input: Record<string, unknown>) => {
      capturedInput = input;
      return { choices: [{ message: { content: modelOutput } }] };
    });
    const request = new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'cloudflare',
        extraction: true,
        formSchema: [{ key: 'warehouseReceiptNo', label: 'شماره قبض انبار' }, { key: 'grossWeight', label: 'وزن ناخالص' }],
        document_images: [{ data: 'Zm9v', mime_type: 'image/jpeg', page_number: 4 }],
      }),
    });

    const response = await handleAiApi(request, { AI: { run } });
    const result = await response.json() as {
      data?: Record<string, string>;
      evidence?: Record<string, { page_number: number; quote: string }>;
      status?: string;
    };

    expect(response.status).toBe(200);
    expect(result.status).toBe('completed');
    expect(result.data).toEqual({ warehouseReceiptNo: 'WH-81', grossWeight: '2500' });
    expect(result.evidence).toEqual({
      warehouseReceiptNo: { page_number: 4, quote: 'شماره قبض انبار: WH-81' },
    });
    expect(run).toHaveBeenCalledOnce();

    const callInput = capturedInput as Record<string, unknown> | null;
    const messages = callInput?.messages as Array<{ content: Array<{ type: string; text?: string }> }>;
    const content = messages[0].content;
    expect(content[0].text).toContain('verbatim');
    expect(content.some(item => item.text?.includes('Original source PDF page number: 4'))).toBe(true);
  });

  it('does not make up evidence when a model output omits it', async () => {
    const run = vi.fn(async () => ({
      choices: [{ message: { content: JSON.stringify({ answer: 'خواندن انجام شد.', data: { warehouseReceiptNo: 'WH-81' } }) } }],
    }));
    const response = await handleAiApi(new Request('https://customs.test/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'cloudflare',
        extraction: true,
        formSchema: [{ key: 'warehouseReceiptNo', label: 'شماره قبض انبار' }],
        document_images: [{ data: 'Zm9v', mime_type: 'image/jpeg', page_number: 1 }],
      }),
    }), { AI: { run } });
    const result = await response.json() as { evidence?: Record<string, unknown> };
    expect(response.status).toBe(200);
    expect(result.evidence).toEqual({});
  });
});
