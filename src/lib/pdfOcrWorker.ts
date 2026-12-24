import { createWorker } from 'tesseract.js';

export type PdfOcrWorker = Awaited<ReturnType<typeof createWorker>>;
export type PdfOcrProgressListener = (status: string, progress: number) => void;

export const PDF_OCR_WORKER_INIT_TIMEOUT_MS = 60_000;

export function getPdfOcrAssetPaths(origin: string) {
  const directory = new URL('/ocr/', origin);
  return {
    workerPath: new URL('worker.min.js', directory).toString(),
    langPath: new URL('/ocr', origin).toString(),
    corePath: directory.toString(),
  };
}

export function getPdfOcrWorkerOptions(origin: string) {
  return {
    ...getPdfOcrAssetPaths(origin),
    workerBlobURL: false,
    gzip: true,
  };
}

export async function createPdfOcrWorker(
  onProgress?: PdfOcrProgressListener,
): Promise<PdfOcrWorker> {
  const workerOptions = getPdfOcrWorkerOptions(window.location.origin);
  const workerPromise = createWorker('fas+eng', undefined, {
    ...workerOptions,
    // Use same-origin assets directly. Blob workers and CDN fallbacks are unreliable
    // in installed iOS PWAs and can be blocked by browser CORS/CSP policies.
    logger: (message) => {
      const status = typeof message.status === 'string' ? message.status : '';
      const progress = Number(message.progress);
      if (status) onProgress?.(status, Number.isFinite(progress) ? progress : 0);
    },
  });

  let timeoutId = 0;
  try {
    return await Promise.race([
      workerPromise,
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new Error('بارگذاری موتور OCR محلی بیش از ۶۰ ثانیه طول کشید؛ اتصال فایل‌های /ocr را بررسی کنید.'));
        }, PDF_OCR_WORKER_INIT_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    // If initialization finishes after the timeout, immediately release the worker.
    void workerPromise.then((worker) => worker.terminate()).catch(() => undefined);
    throw error;
  } finally {
    if (timeoutId) window.clearTimeout(timeoutId);
  }
}
