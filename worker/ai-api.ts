export type AiProvider = 'cloudflare' | 'grok' | 'openai' | 'gemini';
export interface AiApiEnvironment {
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  AI_DEFAULT_PROVIDER?: string;
  AI_DEFAULT_MODEL?: string;
  AI_GROK_MODEL?: string;
  AI_OPENAI_MODEL?: string;
  AI_GEMINI_MODEL?: string;
  XAI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string;
}
type FormField = { key: string; label: string; options?: string[] };
type DocumentImage = { data: string; mime_type: string; page_number?: number };
type ModelSourceEvidence = { page_number: number; quote: string };
type Parsed = { answer: string; data: Record<string, string> | null; evidence: Record<string, ModelSourceEvidence> };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const allowedMimeTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const allowedImageMimeTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_DOCUMENT_BASE64_CHARS = 16 * 1024 * 1024;
const MAX_DOCUMENT_IMAGES = 12;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
function parseModelJson(text: string): Parsed | null {
  const cleaned = text.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, '');
  try {
    const value: unknown = JSON.parse(cleaned);
    if (!isRecord(value) || typeof value.answer !== 'string') return null;
    const data = isRecord(value.data)
      ? Object.fromEntries(Object.entries(value.data).filter((entry): entry is [string, string] => typeof entry[1] === 'string').slice(0, 100))
      : null;
    const evidence = isRecord(value.evidence)
      ? Object.fromEntries(Object.entries(value.evidence).flatMap(([key, candidate]) => {
          if (!isRecord(candidate)) return [];
          const pageNumber = candidate.page_number;
          const quote = candidate.quote;
          if (typeof pageNumber !== 'number' || !Number.isInteger(pageNumber) || pageNumber < 1 ||
              typeof quote !== 'string' || quote.trim().length < 2) return [];
          return [[key, { page_number: pageNumber, quote: quote.trim().slice(0, 800) }]];
        }).slice(0, 100))
      : {};
    return { answer: value.answer.slice(0, 12000), data, evidence };
  } catch { return null; }
}
function cleanFields(value: Record<string, string> | null, schema: FormField[]): Record<string, string> | null {
  if (!value) return null;
  const allowed = new Set(schema.map(field => field.key));
  return Object.fromEntries(Object.entries(value).filter(([key]) => allowed.has(key)).map(([key, item]) => [key, item.trim().slice(0, 2000)]));
}
function extractText(payload: unknown): string {
  if (!isRecord(payload)) return '';
  if (typeof payload.output_text === 'string') return payload.output_text;
  if (typeof payload.response === 'string') return payload.response;
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const candidate = isRecord(candidates[0]) ? candidates[0] : null;
  const content = candidate && isRecord(candidate.content) ? candidate.content : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  if (parts.length) return parts.map(part => isRecord(part) && typeof part.text === 'string' ? part.text : '').join('\n');
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const choice = isRecord(choices[0]) ? choices[0] : null;
  const message = choice && isRecord(choice.message) ? choice.message : null;
  return message && typeof message.content === 'string' ? message.content : '';
}
async function providerFetch(url: string, apiKey: string, body: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
  } catch { throw new Error('AI_TIMEOUT'); }
  if (response.status === 429) throw new Error('AI_RATE_LIMITED');
  if (!response.ok) throw new Error('AI_PROVIDER_ERROR');
  try { return await response.json(); } catch { throw new Error('AI_EMPTY_RESPONSE'); }
}
function promptFor(input: Record<string, unknown>, schema: FormField[], extraction: boolean): string {
  const context = typeof input.page_context === 'string' ? input.page_context.slice(0, 3000) : '';
  if (!extraction) return [
    'You are the Customs OS assistant. Answer in Persian unless the user writes in another language.',
    'Do not claim access to live Customs OS records. Use only this request context and attached document.',
    'Page context: ' + context,
    'User request: ' + (typeof input.query === 'string' ? input.query.slice(0, 6000) : ''),
  ].join('\n');
  return [
    'You extract facts from customs and shipping documents for a customs operations system.',
    'Never guess or fabricate identifiers, dates, weights, vessel status, owner identity, or port names. Omit unknown/unreadable values.',
    'Return only valid JSON with exactly three top-level keys: answer (short Persian review summary), data (object mapping only supplied form field keys to string values), and evidence (object mapping each supported field key to {page_number, quote}).',
    'Each attached image is preceded by a text label containing its ORIGINAL page_number from the source PDF. Use that exact page_number in the evidence object; never infer or count pages from the order of the current batch.',
    'Preserve source values faithfully. Distinguish cargo owner from consignee, shipper, notify party, carrier and agent.',
    input.shipmentExtraction === true
      ? 'This is initial shipment registration: extract cargo/shipment data, cargo owner, vessel identity and voyage, vessel/cargo status, and document details. Do not assign a party as owner unless the document clearly establishes it.'
      : 'Extract only values relevant to the supplied form schema.',
    'For a field with options, return only one exact option value. Otherwise preserve the source text.',
    'For every non-empty data field, include evidence with the 1-based page_number and a short quote copied verbatim from that exact page. The quote must visibly support the returned value. Use the actual page_number supplied with the page image/context. Never invent page numbers or quotes. If you cannot identify a precise source area, omit the field from data and evidence rather than guess. Do not cite a laboratory template instruction as document evidence.',
    'If documents conflict, describe the conflict in answer and do not select a value automatically.',
    'Form schema: ' + JSON.stringify(schema),
    'Page context: ' + context,
  ].join('\n');
}
function parseSchema(input: Record<string, unknown>): FormField[] {
  return (Array.isArray(input.formSchema) ? input.formSchema : []).slice(0, 100).flatMap((item): FormField[] => {
    if (!isRecord(item) || typeof item.key !== 'string' || typeof item.label !== 'string') return [];
    const key = item.key.trim().slice(0, 120), label = item.label.trim().slice(0, 200);
    if (!key || !label) return [];
    return [{ key, label, ...(Array.isArray(item.options) ? { options: item.options.filter((v): v is string => typeof v === 'string').slice(0, 100) } : {}) }];
  });
}
function parseDocumentImages(input: Record<string, unknown>): DocumentImage[] {
  if (!Array.isArray(input.document_images)) return [];
  return input.document_images.slice(0, MAX_DOCUMENT_IMAGES).flatMap((item): DocumentImage[] => {
    if (!isRecord(item) || typeof item.data !== 'string' || !item.data) return [];
    const mime = typeof item.mime_type === 'string' ? item.mime_type.toLowerCase() : '';
    if (!allowedImageMimeTypes.has(mime)) return [];
    const page = typeof item.page_number === 'number' && Number.isInteger(item.page_number) ? item.page_number : undefined;
    return [{ data: item.data, mime_type: mime, ...(page ? { page_number: page } : {}) }];
  });
}
async function callCloudflare(env: AiApiEnvironment, model: string, prompt: string, mime: string, data: string, images: DocumentImage[]): Promise<string> {
  if (!env.AI) throw new Error('AI_NOT_CONFIGURED');
  if (data && mime === 'application/pdf') throw new Error('AI_DOCUMENT_UNSUPPORTED');
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  if (data && allowedImageMimeTypes.has(mime)) content.push({ type: 'text', text: 'Original source document page number: 1. The following image is the full source image.' });
  if (data) content.push({ type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } });
  for (const image of images) {
    if (image.page_number) content.push({ type: 'text', text: 'Original source PDF page number: ' + image.page_number + '. The following image is this exact page.' });
    content.push({ type: 'image_url', image_url: { url: 'data:' + image.mime_type + ';base64,' + image.data } });
  }
  const result = await env.AI.run(model, {
    messages: [{ role: 'user', content }],
    max_tokens: 4096,
    temperature: 0,
  });
  return extractText(result);
}
async function callGemini(env: AiApiEnvironment, model: string, prompt: string, mime: string, data: string, images: DocumentImage[]): Promise<string> {
  if (!env.GEMINI_API_KEY) throw new Error('AI_NOT_CONFIGURED');
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (data && allowedImageMimeTypes.has(mime)) parts.push({ text: 'Original source document page number: 1. The following image is the full source image.' });
  if (data) parts.push({ inline_data: { mime_type: mime, data } });
  for (const image of images) {
    if (image.page_number) parts.push({ text: 'Original source PDF page number: ' + image.page_number + '. The following image is this exact page.' });
    parts.push({ inline_data: { mime_type: image.mime_type, data: image.data } });
  }
  const result = await providerFetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(env.GEMINI_API_KEY),
    '',
    { contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, maxOutputTokens: 4096 } },
  );
  return extractText(result);
}
async function callOpenAi(env: AiApiEnvironment, model: string, prompt: string, mime: string, data: string, fileName: string, images: DocumentImage[]): Promise<string> {
  if (!env.OPENAI_API_KEY) throw new Error('AI_NOT_CONFIGURED');
  const content: Array<Record<string, unknown>> = [{ type: 'input_text', text: prompt }];
  if (data && mime === 'application/pdf') content.push({ type: 'input_file', filename: fileName || 'document.pdf', file_data: 'data:application/pdf;base64,' + data });
  else if (data) {
    content.push({ type: 'input_text', text: 'Original source document page number: 1. The following image is the full source image.' });
    content.push({ type: 'input_image', image_url: 'data:' + mime + ';base64,' + data });
  }
  for (const image of images) {
    if (image.page_number) content.push({ type: 'input_text', text: 'Original source PDF page number: ' + image.page_number + '. The following image is this exact page.' });
    content.push({ type: 'input_image', image_url: 'data:' + image.mime_type + ';base64,' + image.data });
  }
  const result = await providerFetch('https://api.openai.com/v1/responses', env.OPENAI_API_KEY, {
    model, input: [{ role: 'user', content }], temperature: 0, max_output_tokens: 4096,
  });
  return extractText(result);
}
async function callGrok(env: AiApiEnvironment, model: string, prompt: string, mime: string, data: string, images: DocumentImage[]): Promise<string> {
  if (!env.XAI_API_KEY) throw new Error('AI_NOT_CONFIGURED');
  if (data && mime === 'application/pdf') throw new Error('AI_DOCUMENT_UNSUPPORTED');
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: prompt }];
  if (data) content.push({ type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + data } });
  for (const image of images) {
    if (image.page_number) content.push({ type: 'text', text: 'Original source PDF page number: ' + image.page_number + '. The following image is this exact page.' });
    content.push({ type: 'image_url', image_url: { url: 'data:' + image.mime_type + ';base64,' + image.data } });
  }
  const result = await providerFetch('https://api.x.ai/v1/chat/completions', env.XAI_API_KEY, {
    model, messages: [{ role: 'user', content }], temperature: 0, max_tokens: 4096,
  });
  return extractText(result);
}
export async function handleAiApi(request: Request, env: AiApiEnvironment): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  let input: Record<string, unknown>;
  try {
    const value: unknown = await request.json();
    if (!isRecord(value)) return json({ error: 'INVALID_REQUEST' }, 400);
    input = value;
  } catch { return json({ error: 'INVALID_REQUEST' }, 400); }
  const extraction = input.extraction === true;
  const data = typeof input.document_data === 'string' ? input.document_data : '';
  const mime = typeof input.document_mime_type === 'string' ? input.document_mime_type.toLowerCase() : '';
  const images = parseDocumentImages(input);
  if (extraction && !data && images.length === 0) return json({ error: 'AI_DOCUMENT_REQUIRED' }, 400);
  if (data && !allowedMimeTypes.has(mime)) return json({ error: 'UNSUPPORTED_DOCUMENT_TYPE' }, 415);
  if (data.length + images.reduce((total, image) => total + image.data.length, 0) > MAX_DOCUMENT_BASE64_CHARS) return json({ error: 'DOCUMENT_TOO_LARGE' }, 413);
  if (Array.isArray(input.document_images) && input.document_images.length > MAX_DOCUMENT_IMAGES) return json({ error: 'TOO_MANY_DOCUMENT_PAGES' }, 413);
  if (Array.isArray(input.document_images) && images.length !== input.document_images.length) return json({ error: 'INVALID_DOCUMENT_IMAGES' }, 415);
  const provider = (typeof input.provider === 'string' ? input.provider : env.AI_DEFAULT_PROVIDER || 'cloudflare') as AiProvider;
  if (!['cloudflare', 'grok', 'openai', 'gemini'].includes(provider)) return json({ error: 'AI_PROVIDER_INVALID' }, 400);
  const schema = parseSchema(input);
  const prompt = promptFor(input, schema, extraction);
  const model = provider === 'cloudflare' ? (env.AI_DEFAULT_MODEL || '@cf/mistralai/mistral-small-3.1-24b-instruct')
    : provider === 'grok' ? (env.AI_GROK_MODEL || 'grok-4.7')
    : provider === 'openai' ? (env.AI_OPENAI_MODEL || 'gpt-4.1-mini')
    : (env.AI_GEMINI_MODEL || 'gemini-2.5-flash');
  try {
    let output = '';
    if (provider === 'cloudflare') output = await callCloudflare(env, model, prompt, mime, data, images);
    else if (provider === 'grok') output = await callGrok(env, model, prompt, mime, data, images);
    else if (provider === 'openai') output = await callOpenAi(env, model, prompt, mime, data, typeof input.document_file_name === 'string' ? input.document_file_name.slice(0, 160) : 'document.pdf', images);
    else output = await callGemini(env, model, prompt, mime, data, images);
    if (!output) return json({ error: 'AI_EMPTY_RESPONSE' }, 502);
    if (extraction) {
      const parsed = parseModelJson(output);
      if (!parsed) return json({ error: 'AI_INVALID_JSON' }, 502);
      const cleanData = cleanFields(parsed.data, schema);
      const allowedEvidenceKeys = new Set(schema.map(field => field.key));
      const cleanEvidence = Object.fromEntries(Object.entries(parsed.evidence)
        .filter(([key, source]) => allowedEvidenceKeys.has(key) && Boolean(cleanData?.[key]) &&
          Number.isInteger(source.page_number) && source.page_number > 0 && source.quote.trim().length >= 2));
      return json({ answer: parsed.answer, data: cleanData, evidence: cleanEvidence, provider, model, status: 'completed', context_loaded: false, persisted: false });
    }
    return json({ answer: output.slice(0, 12000), data: null, provider, model, status: 'completed', context_loaded: false, persisted: false });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'AI_PROVIDER_ERROR';
    const status = code === 'AI_NOT_CONFIGURED' ? 503 : code === 'AI_RATE_LIMITED' ? 429 : code === 'AI_TIMEOUT' ? 504 : code === 'AI_DOCUMENT_UNSUPPORTED' ? 415 : 502;
    return json({ error: code, message: code === 'AI_DOCUMENT_UNSUPPORTED'
      ? 'این ارائه‌دهنده PDF را مستقیم نمی‌پذیرد؛ فایل را به تصویر تبدیل کنید یا از OpenAI/Gemini استفاده کنید.'
      : code === 'AI_NOT_CONFIGURED' ? 'ارائه‌دهنده انتخاب‌شده در Cloudflare پیکربندی نشده است.'
      : code === 'AI_RATE_LIMITED' ? 'سهمیه درخواست هوش مصنوعی موقتاً تمام شده است.'
      : 'پردازش درخواست هوش مصنوعی ناموفق بود.' }, status);
  }
}
