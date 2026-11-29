export interface CloudflareAiFormField { key: string; label: string; options?: string[]; }
export interface CloudflareAiRequest {
  query: string;
  pageContext?: string;
  document?: { data: string; mimeType: string; fileName: string };
  extraction?: boolean;
  shipmentExtraction?: boolean;
  formSchema?: CloudflareAiFormField[];
}
export interface CloudflareAiResponse {
  answer: string;
  data: Record<string, string> | null;
  provider: string;
  model: string;
  status: string;
  context_loaded: false;
  persisted: false;
}
export class CloudflareAiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number, message?: string) {
    const messages: Record<string, string> = {
      UNAUTHORIZED: 'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
      ORIGIN_FORBIDDEN: 'درخواست از مبدأ غیرمجاز ارسال شده است.',
      AI_NOT_CONFIGURED: 'کلید Gemini در محیط Cloudflare تنظیم نشده است.',
      AI_RATE_LIMITED: 'سهمیهٔ Gemini در حال حاضر در دسترس نیست؛ کمی بعد دوباره تلاش کنید.',
      AI_PROVIDER_ERROR: 'سرویس Gemini پاسخ موفق نداد.',
      AI_TIMEOUT: 'پاسخ Gemini بیش از حد طول کشید.',
      AI_EMPTY_RESPONSE: 'مدل پاسخ متنی برنگرداند.',
      AI_INVALID_JSON: 'خروجی استخراج ساختار معتبری نداشت.',
      DOCUMENT_TOO_LARGE: 'حجم سند بیشتر از حد مجاز ۱۲ مگابایت است.',
      AI_DOCUMENT_REQUIRED: 'برای استخراج، ابتدا یک فایل PDF یا تصویر انتخاب کنید.',
      UNSUPPORTED_DOCUMENT_TYPE: 'فقط PDF و تصاویر PNG، JPEG یا WebP پشتیبانی می‌شوند.',
      INVALID_FORM_SCHEMA: 'ساختار فیلدهای فرم معتبر نیست؛ صفحه را تازه‌سازی کنید.',
      INVALID_REQUEST: 'درخواست ارسالی معتبر نیست.',
      NETWORK_ERROR: 'ارتباط با Worker برقرار نشد.',
    };
    super(message || messages[code] || 'پردازش هوش مصنوعی انجام نشد.');
    this.name = 'CloudflareAiError';
    this.code = code;
    this.status = status;
  }
}
export async function generateWithCloudflareAi(input: CloudflareAiRequest): Promise<CloudflareAiResponse> {
  const body: Record<string, unknown> = {
    query: input.query,
    page_context: input.pageContext || '',
  };
  if (input.extraction) {
    body.extraction = true;
    body.formFill = true;
  }
  if (input.shipmentExtraction) body.shipmentExtraction = true;
  if (input.formSchema?.length) body.formSchema = input.formSchema;
  if (input.document) {
    body.document_data = input.document.data;
    body.document_mime_type = input.document.mimeType;
  }

  let response: Response;
  try {
    response = await fetch('/api/ai', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new CloudflareAiError('NETWORK_ERROR', 0);
  }

  let payload: Record<string, unknown>;
  try {
    payload = await response.json() as Record<string, unknown>;
  } catch {
    throw new CloudflareAiError('INVALID_RESPONSE', response.status);
  }
  if (!response.ok) {
    throw new CloudflareAiError(
      typeof payload.error === 'string' ? payload.error : 'AI_REQUEST_FAILED',
      response.status,
      typeof payload.message === 'string' ? payload.message : undefined,
    );
  }
  if (typeof payload.answer !== 'string' || payload.status !== 'completed') {
    throw new CloudflareAiError('INVALID_RESPONSE', response.status);
  }
  const data = payload.data;
  if (data !== null && (typeof data !== 'object' || Array.isArray(data))) {
    throw new CloudflareAiError('INVALID_RESPONSE', response.status);
  }
  return {
    answer: payload.answer,
    data: data as Record<string, string> | null,
    provider: typeof payload.provider === 'string' ? payload.provider : 'Gemini',
    model: typeof payload.model === 'string' ? payload.model : 'gemini-2.5-flash',
    status: 'completed',
    context_loaded: false,
    persisted: false,
  };
}
