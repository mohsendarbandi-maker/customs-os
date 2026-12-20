export interface AiApiEnvironment {
  GEMINI_API_KEY?: string;
}

type FormField = { key: string; label: string; options?: string[] };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

const allowedMimeTypes = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const MAX_DOCUMENT_BASE64_CHARS = 16 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanFields(value: unknown, schema: FormField[]): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const allowed = new Set(schema.map(field => field.key));
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!allowed.has(key) || typeof item !== 'string') continue;
    result[key] = item.trim().slice(0, 2000);
  }
  return result;
}

function parseModelJson(text: string): { answer: string; data: Record<string, string> | null } | null {
  const cleaned = text.trim().replace(/^\u0060\u0060\u0060(?:json)?\s*/i, '').replace(/\s*\u0060\u0060\u0060$/, '');
  try {
    const value = JSON.parse(cleaned) as unknown;
    if (!isRecord(value) || typeof value.answer !== 'string') return null;
    return {
      answer: value.answer.slice(0, 12000),
      data: isRecord(value.data) ? Object.fromEntries(
        Object.entries(value.data).filter((entry): entry is [string, string] => typeof entry[1] === 'string').slice(0, 100),
      ) : null,
    };
  } catch {
    return null;
  }
}

export async function handleAiApi(
  request: Request,
  env: AiApiEnvironment,
): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  if (!env.GEMINI_API_KEY) return json({ error: 'AI_NOT_CONFIGURED', message: 'کلید Gemini در تنظیمات Cloudflare Worker موجود نیست.' }, 503);

  let input: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isRecord(parsed)) return json({ error: 'INVALID_REQUEST' }, 400);
    input = parsed;
  } catch {
    return json({ error: 'INVALID_REQUEST' }, 400);
  }

  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 6000) : '';
  const extraction = input.extraction === true;
  const shipmentExtraction = input.shipmentExtraction === true;
  const documentData = typeof input.document_data === 'string' ? input.document_data : '';
  const mimeType = typeof input.document_mime_type === 'string' ? input.document_mime_type.toLowerCase() : '';
  if (extraction && !documentData) return json({ error: 'AI_DOCUMENT_REQUIRED' }, 400);
  if (documentData && (!allowedMimeTypes.has(mimeType) || documentData.length > MAX_DOCUMENT_BASE64_CHARS)) {
    return json({ error: documentData.length > MAX_DOCUMENT_BASE64_CHARS ? 'DOCUMENT_TOO_LARGE' : 'UNSUPPORTED_DOCUMENT_TYPE' }, 413);
  }

  const rawSchema = Array.isArray(input.formSchema) ? input.formSchema : [];
  const schema: FormField[] = rawSchema.slice(0, 100).flatMap((item): FormField[] => {
    if (!isRecord(item) || typeof item.key !== 'string' || typeof item.label !== 'string') return [];
    const key = item.key.trim().slice(0, 120);
    const label = item.label.trim().slice(0, 200);
    if (!key || !label) return [];
    return [{ key, label, ...(Array.isArray(item.options) ? { options: item.options.filter((v): v is string => typeof v === 'string').slice(0, 30) } : {}) }];
  });

  const context = typeof input.page_context === 'string' ? input.page_context.slice(0, 3000) : '';
  const systemPrompt = extraction
    ? [
        'You extract facts from customs and shipping documents for a customs operations system.',
        'Never guess, infer missing values, or fabricate identifiers, dates, weights, vessel status, owner identity, or port names.',
        'Return only valid JSON with exactly two top-level keys: answer (short Persian review summary) and data (object mapping only supplied form field keys to string values).',
        'Use only keys in the supplied schema. Omit unknown or unreadable values. Preserve source values faithfully; normalize digits only when unambiguous.',
        shipmentExtraction
          ? 'This is initial shipment registration. Identify cargo/shipment data, cargo owner, vessel identity and voyage, vessel/cargo status, and document details. Distinguish the cargo owner from consignee, shipper, notify party, carrier, and agent; do not assign a party to the owner field unless the document clearly establishes it.'
          : 'Extract only values relevant to the supplied form schema.',
        'If documents conflict, mention the conflict in answer and do not choose a value automatically.',
        'Form schema: ' + JSON.stringify(schema),
        'Page context: ' + context,
      ].join('\n')
    : [
        'You are the Customs OS assistant. Answer in Persian unless the user writes in another language.',
        'Do not claim access to live Customs OS records. Use only this request context and attached document.',
        'Page context: ' + context,
        'User request: ' + query,
      ].join('\n');

  const parts: Array<Record<string, unknown>> = [{ text: systemPrompt }];
  if (documentData) parts.push({ inline_data: { mime_type: mimeType, data: documentData } });
  if (!extraction && query) parts.push({ text: query });

  let upstream: Response;
  try {
    upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(env.GEMINI_API_KEY), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: extraction
          ? { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 4096 }
          : { temperature: 0.2, maxOutputTokens: 2048 },
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    return json({ error: 'AI_TIMEOUT', message: 'ارتباط با سرویس Gemini برقرار نشد یا زمان پردازش تمام شد.' }, 504);
  }

  if (upstream.status === 429) return json({ error: 'AI_RATE_LIMITED' }, 429);
  if (!upstream.ok) {
    // Do not return provider response bodies; they can contain operational details.
    return json({ error: 'AI_PROVIDER_ERROR', message: 'سرویس Gemini پاسخ موفق نداد.' }, 502);
  }

  let providerPayload: Record<string, unknown>;
  try {
    providerPayload = await upstream.json() as Record<string, unknown>;
  } catch {
    return json({ error: 'AI_EMPTY_RESPONSE' }, 502);
  }
  const candidates = Array.isArray(providerPayload.candidates) ? providerPayload.candidates : [];
  const first = isRecord(candidates[0]) ? candidates[0] : null;
  const candidateContent = first && isRecord(first.content) ? first.content : null;
  const responseParts = candidateContent && Array.isArray(candidateContent.parts) ? candidateContent.parts : [];
  const modelText = responseParts.map(part => isRecord(part) && typeof part.text === 'string' ? part.text : '').join('\n').trim();
  if (!modelText) return json({ error: 'AI_EMPTY_RESPONSE' }, 502);

  if (extraction) {
    const parsed = parseModelJson(modelText);
    if (!parsed) return json({ error: 'AI_INVALID_JSON' }, 502);
    const data = cleanFields(parsed.data, schema);
    return json({
      answer: parsed.answer,
      data,
      provider: 'Gemini',
      model: 'gemini-2.5-flash',
      status: 'completed',
      context_loaded: false,
      persisted: false,
    });
  }

  return json({
    answer: modelText.slice(0, 12000),
    data: null,
    provider: 'Gemini',
    model: 'gemini-2.5-flash',
    status: 'completed',
    context_loaded: false,
    persisted: false,
  });
}
