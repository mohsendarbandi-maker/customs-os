import type { RecognitionSample } from './pdfRecognition';

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw new Error('ارتباط با کتابخانه تشخیص PDF در Cloudflare برقرار نشد.');
  }
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || body?.ok === false || !body) {
    const code = typeof body?.error === 'string' ? body.error : 'PDF_RECOGNITION_REQUEST_FAILED';
    throw new Error(code);
  }
  return body as T;
};
export async function loadCloudflarePdfRecognitionSamples(): Promise<RecognitionSample[]> {
  const result = await request<{ samples?: RecognitionSample[] }>('/api/pdf-recognition/samples');
  return Array.isArray(result.samples) ? result.samples : [];
}
export async function saveCloudflarePdfRecognitionSample(input: {
  documentType: string;
  sampleName: string;
  sourceFilename: string;
  sourceMimeType: string;
  sampleHash: string;
  pageCount: number;
  features: RecognitionSample['features'] & { fieldMappings?: Record<string, string> };
}): Promise<RecognitionSample> {
  const result = await request<{ sample?: RecognitionSample }>('/api/pdf-recognition/samples', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (!result.sample) throw new Error('نمونه در Cloudflare D1 ذخیره نشد.');
  return result.sample;
}
export async function deleteCloudflarePdfRecognitionSample(id: string): Promise<void> {
  await request('/api/pdf-recognition/samples/' + encodeURIComponent(id), { method: 'DELETE' });
}
