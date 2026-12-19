import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createWorker } from 'tesseract.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.mjs',
  import.meta.url,
).toString();

export function normalizeDocumentText(value: string, maxChars = 26_000): string {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);
}

type Progress = (message: string) => void;
export type DocumentTextExtractionOptions = { forceOcr?: boolean };

const OCR_BOOTSTRAP_ASSETS = [
  'worker.min.js',
  'fas.traineddata.gz',
  'eng.traineddata.gz',
] as const;

let ocrAssetsCheck: Promise<void> | null = null;

/**
 * Tesseract must be fully self-hosted: the worker, all compatible WebAssembly
 * cores, and both language models are served from this same origin. Validate
 * them before starting OCR so a missing asset produces an actionable error
 * instead of an opaque WebWorker rejection.
 */
export async function verifyLocalOcrAssets(): Promise<void> {
  if (!ocrAssetsCheck) {
    ocrAssetsCheck = (async () => {
      for (const name of OCR_BOOTSTRAP_ASSETS) {
        const url = new URL('/ocr/' + name, window.location.origin).toString();
        let response: Response;
        try {
          // GET is intentional: the Workbox CacheFirst /ocr route stores the
          // worker and language models for repeat/offline extraction. HEAD
          // would bypass that GET-only runtime cache on every page reload.
          response = await fetch(url, {
            method: 'GET',
            credentials: 'same-origin',
          });
        } catch {
          throw new Error('فایل OCR روی سایت در دسترس نیست: /ocr/' + name + '. اتصال اینترنت را بررسی کنید؛ فایل‌ها در اولین اجرای موفق برای استفاده‌های بعدی ذخیره می‌شوند.');
        }
        if (!response.ok) {
          throw new Error('فایل OCR روی سایت پیدا نشد: /ocr/' + name + ' (HTTP ' + response.status + '). نسخهٔ برنامه را تازه‌سازی کنید و دوباره تلاش کنید.');
        }
        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) {
          throw new Error('به‌جای فایل OCR، صفحهٔ وب دریافت شد: /ocr/' + name + '. فایل‌های OCR در نسخهٔ سایت کامل منتشر نشده‌اند.');
        }
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength < 1024) {
          throw new Error('فایل OCR ناقص یا خالی است: /ocr/' + name + '. صفحه را تازه‌سازی کنید و دوباره تلاش کنید.');
        }
      }
    })().catch((error) => {
      ocrAssetsCheck = null;
      throw error;
    });
  }
  return ocrAssetsCheck;
}

/**
 * Extract embedded PDF text first. For scanned or low-text PDF pages, render
 * the page and run Persian + English OCR. forceOcr is a second-pass fallback
 * for PDFs whose hidden text layer exists but contains no useful customs fields.
 */
export async function extractDocumentText(
  file: File,
  onProgress: Progress = () => undefined,
  options: DocumentTextExtractionOptions = {},
): Promise<string> {
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || name.endsWith('.pdf');
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|tiff?)$/.test(name);

  if (!isPdf && !isImage) {
    throw new Error('قالب این سند برای استخراج متن پشتیبانی نمی‌شود. فقط PDF و تصویر پشتیبانی می‌شود.');
  }

  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  const chunks: string[] = [];

  const getOcrWorker = async () => {
    if (!worker) {
      onProgress('در حال بررسی فایل‌های OCR فارسی و انگلیسی روی سایت…');
      await verifyLocalOcrAssets();
      onProgress('در حال راه‌اندازی OCR فارسی و انگلیسی روی همین دستگاه…');
      const ocrRoot = new URL('/ocr/', window.location.origin).toString();
      const langPath = ocrRoot.replace(/\/$/, '');
      try {
        worker = await createWorker('fas+eng', 1, {
          workerPath: new URL('worker.min.js', ocrRoot).toString(),
          langPath,
          corePath: ocrRoot,
          workerBlobURL: false,
          cachePath: 'customs-os-ocr-v1',
          logger: (event) => {
            if (event.status === 'loading language traineddata') {
              const percentage = Math.round((event.progress || 0) * 100);
              onProgress('در حال بارگیری مدل زبان فارسی و انگلیسی OCR… ' + percentage + '٪');
            } else if (event.status === 'initializing tesseract') {
              onProgress('در حال آماده‌سازی موتور OCR…');
            }
          },
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        if (/fetch|network|traineddata|tesseractcore|worker/i.test(detail)) {
          throw new Error('موتور OCR در مرورگر بارگیری نشد: ' + detail + ' صفحه را تازه‌سازی کنید؛ اگر خطا تکرار شد، متن همین پیام را برای پشتیبانی بفرستید.');
        }
        throw new Error('راه‌اندازی OCR ناموفق بود: ' + detail);
      }
    }
    return worker;
  };

  try {
    if (isPdf) {
      onProgress('در حال خواندن متن صفحات PDF…');
      const pdf = await pdfjsLib.getDocument({
        data: await file.arrayBuffer(),
        useSystemFonts: true,
      }).promise;
      const pageLimit = Math.min(pdf.numPages, 40);
      for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber += 1) {
        onProgress('در حال بررسی صفحه ' + pageNumber + ' از ' + pdf.numPages + '…');
        const page = await pdf.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const pageText = textContent.items
          .map((item: any) => typeof item.str === 'string' ? item.str : '')
          .filter(Boolean)
          .join(' ')
          .trim();

        if (pageText.length >= 12) {
          chunks.push('[صفحه ' + pageNumber + ' · متن PDF]\n' + pageText);
        }

        const shouldRunOcr = options.forceOcr === true || pageText.length < 80;
        if (shouldRunOcr) {
          onProgress('در حال آماده‌سازی تصویر صفحه ' + pageNumber + ' برای OCR…');
          const viewport = page.getViewport({ scale: 1.6 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          try {
            const context = canvas.getContext('2d');
            if (!context) throw new Error('ساخت تصویر صفحه PDF برای OCR ناموفق بود.');
            await page.render({ canvasContext: context, viewport }).promise;
            const ocr = await getOcrWorker();
            onProgress('در حال OCR صفحه ' + pageNumber + ' به فارسی و انگلیسی…');
            const result = await ocr.recognize(canvas);
            const recognized = String(result.data?.text || '').trim();
            if (recognized) chunks.push('[صفحه ' + pageNumber + ' · OCR]\n' + recognized);
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        }

        if (chunks.join('\n').length >= 26_000) break;
      }
      if (pdf.numPages > pageLimit) {
        chunks.push('[ادامه سند: برای جلوگیری از پردازش بیش‌ازحد، فقط ' + pageLimit + ' صفحه نخست بررسی شد.]');
      }
    } else {
      onProgress('در حال OCR تصویر سند…');
      const ocr = await getOcrWorker();
      const result = await ocr.recognize(file);
      const recognized = String(result.data?.text || '').trim();
      if (recognized) chunks.push(recognized);
    }
  } finally {
    if (worker) await worker.terminate();
  }

  const output = normalizeDocumentText(chunks.join('\n\n'));
  if (output.length < 12) {
    throw new Error('از سند متن قابل‌خواندنی استخراج نشد. کیفیت تصویر یا اسکن سند را بررسی کنید.');
  }
  return output;
}
