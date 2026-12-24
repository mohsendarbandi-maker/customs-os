import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PDFDocument } from 'pdf-lib';
import {
  Camera, Check, ChevronLeft, ChevronRight, Crop, Image as ImageIcon, Loader2,
  RefreshCw, RotateCcw, Scan, Send, SlidersHorizontal, Sparkles, SwitchCamera, Trash2, Undo2, Wand2, X, Zap,
  ZoomIn, ZoomOut, Info, Palette,
} from 'lucide-react';
import { DEFAULT_SCAN_CORNERS, type ScanCorners, type ScanFilter, type ScanPoint } from '../lib/documentScanner';
import { getCoverCrop, INITIAL_AUTO_CAPTURE_STATE, mapCropQuadToSource, step as stepAutoCapture, type AutoCaptureState, type CoverCrop } from '../lib/scannerState';

type Props = { onCancel: () => void; onComplete: (file: File) => void | Promise<void>; onSelectFile: () => void };
type CameraStatus = 'opening' | 'live' | 'error';
type CameraFacing = 'environment' | 'user';
type DetectionState = 'search' | 'partial' | 'ready' | 'done';
type WorkerPayload = {
  type: 'detect' | 'process';
  width: number;
  height: number;
  pixels: ArrayBuffer;
  corners?: ScanCorners;
  filter?: ScanFilter;
};
type WorkerResponse = {
  id: number;
  type: 'detected' | 'processed' | 'error';
  quad?: ScanCorners | null;
  sharp?: number;
  confidence?: number;
  sig?: Float32Array;
  width?: number;
  height?: number;
  pixels?: ArrayBuffer;
  message?: string;
};
type PendingRequest = { id: number; resolve: (value: WorkerResponse) => void; reject: (error: Error) => void };
type ScanPage = {
  id: string;
  sourceBlob: Blob;
  sourceUrl: string;
  outputBlob: Blob;
  outputUrl: string;
  baseOutputBlob: Blob;
  adjustments: ImageAdjustments;
  sourceWidth: number;
  sourceHeight: number;
  outputWidth: number;
  outputHeight: number;
  corners: ScanCorners;
  filter: ScanFilter;
};
type AiRegion = { x: number; y: number; width: number; height: number };
type AiProvider = 'default' | 'cloudflare' | 'grok' | 'openai' | 'gemini';
type ImageAdjustments = { brightness: number; contrast: number; saturation: number };
const DEFAULT_IMAGE_ADJUSTMENTS: ImageAdjustments = { brightness: 100, contrast: 100, saturation: 100 };
type TorchTrack = Omit<MediaStreamTrack, 'getCapabilities'> & {
  getCapabilities?: () => MediaTrackCapabilities & { torch?: boolean };
};

const MAX_EDGE = 2200;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const FILTERS: Array<{ id: ScanFilter; label: string }> = [
  { id: 'color', label: 'اسکن رنگی' },
  { id: 'document', label: 'سند خوانا' },
  { id: 'original', label: 'اصل تصویر' },
  { id: 'grayscale', label: 'خاکستری' },
  { id: 'bw', label: 'سیاه‌وسفید' },
];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const copyQuad = (quad: ScanCorners): ScanCorners => quad.map((point) => ({ ...point })) as ScanCorners;

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob
    ? resolve(blob) : reject(new Error('ساخت تصویر JPEG ناموفق بود.')), 'image/jpeg', quality));
}


async function waitForVideoEvent(
  video: HTMLVideoElement,
  eventName: 'loadedmetadata' | 'loadeddata' | 'playing',
  ready: () => boolean,
  timeoutMs = 10000,
): Promise<void> {
  if (ready()) return;
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timeout);
      video.removeEventListener(eventName, onReady);
      video.removeEventListener('error', onError);
    };
    const onReady = () => {
      if (!ready()) return;
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('جریان تصویر دوربین در Safari آماده نشد؛ مجوز دوربین را بررسی یا «انتخاب فایل» را انتخاب کنید.'));
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('تصویر زنده دوربین در زمان مناسب آماده نشد؛ صفحه را بازخوانی یا «انتخاب فایل» را انتخاب کنید.'));
    }, timeoutMs);
    video.addEventListener(eventName, onReady);
    video.addEventListener('error', onError, { once: true });
  });
}

async function attachCameraPreview(video: HTMLVideoElement, stream: MediaStream): Promise<void> {
  video.pause();
  video.muted = true;
  video.defaultMuted = true;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('autoplay', '');
  video.setAttribute('playsinline', '');
  video.srcObject = stream;

  await waitForVideoEvent(video, 'loadedmetadata', () => video.videoWidth > 0 && video.videoHeight > 0);
  await video.play();
  await waitForVideoEvent(
    video,
    'playing',
    () => !video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
  );
  await waitForVideoEvent(
    video,
    'loadeddata',
    () => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0,
  );

  // Safari may resolve play() before its first composited camera frame. Do not
  // enable capture/detection until a real video frame has reached the element.
  const frameVideo = video as HTMLVideoElement & {
    requestVideoFrameCallback?: (callback: () => void) => number;
  };
  if (typeof frameVideo.requestVideoFrameCallback === 'function') {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error(
        'دوربین باز شد اما فریم زنده‌ای نمایش داده نشد؛ مجوز Camera را بررسی یا «انتخاب فایل» را انتخاب کنید.',
      )), 8000);
      frameVideo.requestVideoFrameCallback?.(() => {
        window.clearTimeout(timeout);
        resolve();
      });
    });
  } else {
    const start = video.currentTime;
    const deadline = performance.now() + 8000;
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (video.currentTime > start + 0.01 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          resolve();
          return;
        }
        if (performance.now() >= deadline) {
          reject(new Error('فریم زنده دوربین دریافت نشد؛ «انتخاب فایل» را انتخاب کنید.'));
          return;
        }
        window.requestAnimationFrame(check);
      };
      window.requestAnimationFrame(check);
    });
  }
  if (!stream.active || stream.getVideoTracks().every((track) => track.readyState !== 'live')) {
    throw new Error('اتصال دوربین قطع شده است؛ دوباره اسکنر را باز کنید.');
  }
}


function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خواندن تصویر برای دستیار هوش مصنوعی ناموفق بود.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('تصویر قابل تبدیل نیست.'));
    reader.readAsDataURL(blob);
  });
}

function selectionFromPoints(start: ScanPoint, end: ScanPoint): AiRegion {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { x, y, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

function responseBlob(response: WorkerResponse): Promise<Blob> {
  if (!response.pixels || !response.width || !response.height) return Promise.reject(new Error('خروجی پردازش تصویر ناقص است.'));
  const canvas = document.createElement('canvas');
  canvas.width = response.width;
  canvas.height = response.height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) return Promise.reject(new Error('پیش‌نمایش اسکن ساخته نشد.'));
  context.putImageData(new ImageData(new Uint8ClampedArray(response.pixels), response.width, response.height), 0, 0);
  return canvasBlob(canvas, 0.85).finally(() => { canvas.width = 1; canvas.height = 1; });
}

async function blobToImageData(blob: Blob): Promise<{ image: ImageData; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(bitmap.width * scale));
  canvas.height = Math.max(2, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    throw new Error('خواندن تصویر اصلی ناموفق بود.');
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const result = { image: context.getImageData(0, 0, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
  canvas.width = 1;
  canvas.height = 1;
  return result;
}

async function adjustImageBlob(blob: Blob, settings: ImageAdjustments): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(bitmap.width * scale));
  canvas.height = Math.max(2, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
  if (!context) { bitmap.close(); throw new Error('ویرایش رنگ تصویر در این مرورگر پشتیبانی نمی‌شود.'); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const contrast = settings.contrast / 100;
  const saturation = settings.saturation / 100;
  const brightness = (settings.brightness - 100) * 1.55;
  for (let index = 0; index < data.length; index += 4) {
    const luminance = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
    for (let channel = 0; channel < 3; channel += 1) {
      const saturated = luminance + (data[index + channel] - luminance) * saturation;
      data[index + channel] = clamp(Math.round((saturated - 128) * contrast + 128 + brightness), 0, 255);
    }
  }
  context.putImageData(image, 0, 0);
  try { return await canvasBlob(canvas, 0.94); }
  finally { canvas.width = 1; canvas.height = 1; }
}

async function rotateJpeg(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.height;
  canvas.height = bitmap.width;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) {
    bitmap.close();
    throw new Error('چرخاندن صفحه ناموفق بود.');
  }
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(Math.PI / 2);
  context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  bitmap.close();
  const result = await canvasBlob(canvas, 0.85);
  canvas.width = 1;
  canvas.height = 1;
  return result;
}

async function makePdf(pages: ScanPage[], maximumEdge = MAX_EDGE, quality = 0.85): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const item of pages) {
    let source = item.outputBlob;
    if (maximumEdge < MAX_EDGE || quality < 0.85) {
      const bitmap = await createImageBitmap(source);
      const scale = Math.min(1, maximumEdge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(bitmap.width * scale));
      canvas.height = Math.max(2, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) {
        bitmap.close();
        throw new Error('فشرده‌سازی صفحات PDF ناموفق بود.');
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      source = await canvasBlob(canvas, quality);
      canvas.width = 1;
      canvas.height = 1;
    }
    const jpeg = await pdf.embedJpg(await source.arrayBuffer());
    const landscape = jpeg.width > jpeg.height;
    const pageWidth = landscape ? 841.89 : 595.28;
    const pageHeight = landscape ? 595.28 : 841.89;
    const margin = 18;
    const scale = Math.min((pageWidth - margin * 2) / jpeg.width, (pageHeight - margin * 2) / jpeg.height);
    const width = jpeg.width * scale;
    const height = jpeg.height * scale;
    const page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(jpeg, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height });
  }
  return pdf.save({ useObjectStreams: true });
}

const css = `
.pdf-doc-scanner{position:fixed;inset:0;width:100vw;height:100dvh;min-height:100svh;z-index:2147483000;background:#000;overflow:hidden;overscroll-behavior:none;touch-action:pan-x pan-y pinch-zoom;color:#fff;direction:rtl;font-family:inherit}
.pdf-doc-scanner .bar{position:absolute;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:8px 6px;gap:1px;z-index:4;pointer-events:none}
.pdf-doc-scanner .bar>*{pointer-events:auto}
.pdf-doc-scanner .top{top:0;padding-top:calc(8px + env(safe-area-inset-top));background:linear-gradient(#0009,transparent)}
.pdf-doc-scanner .bottom{bottom:0;padding-bottom:calc(8px + env(safe-area-inset-bottom));background:linear-gradient(transparent,#000b)}
.pdf-doc-scanner .tool{width:42px;height:42px;min-width:42px;border:0;border-radius:50%;background:#0009;color:#fff;display:grid;place-items:center;backdrop-filter:blur(8px)}
.pdf-doc-scanner .tool:disabled{opacity:.35}
.pdf-doc-scanner .stage{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;z-index:0;touch-action:none}
.pdf-doc-scanner .stage-frame{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;aspect-ratio:auto;overflow:hidden;background:#050505}
.pdf-doc-scanner video,.pdf-doc-scanner canvas.overlay{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.pdf-doc-scanner canvas.overlay{touch-action:none}
.pdf-doc-scanner .shutter{width:76px;height:76px;border:5px solid #fff;border-radius:50%;background:conic-gradient(#35d27a var(--scan-progress,0%),#ffffff30 0);padding:5px;display:grid;place-items:center;box-shadow:0 0 0 4px #ffffff30}
.pdf-doc-scanner .shutter-inner{width:100%;height:100%;border-radius:50%;background:#fff;display:grid;place-items:center;color:#111}
.pdf-doc-scanner .status{position:absolute;top:calc(64px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:3;max-width:calc(100vw - 32px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-radius:999px;background:#0009;padding:7px 12px;font-size:12px;backdrop-filter:blur(8px)}
.pdf-doc-scanner .panel{position:absolute;z-index:5;left:10px;right:10px;bottom:calc(76px + env(safe-area-inset-bottom));max-height:48dvh;overflow:auto;border:1px solid #ffffff24;border-radius:18px;background:#101318f2;padding:12px;backdrop-filter:blur(14px)}
.pdf-doc-scanner .thumb{width:68px;height:82px;object-fit:contain;background:#fff;border-radius:8px;border:2px solid transparent}
.pdf-doc-scanner .thumb.active{border-color:#39d98a}
.pdf-doc-scanner .edit-stage{position:absolute;inset:0;display:grid;place-items:center;padding:70px 12px 94px;z-index:7}
.pdf-doc-scanner .edit-frame{position:relative;max-width:calc(100vw - 24px);max-height:calc(100dvh - 170px);overflow:hidden}
.pdf-doc-scanner .edit-frame img,.pdf-doc-scanner .edit-frame svg{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.pdf-doc-scanner .loupe{position:absolute;z-index:7;right:14px;top:calc(68px + env(safe-area-inset-top));width:112px;height:112px;border-radius:50%;border:3px solid #fff;box-shadow:0 4px 24px #000b;background-repeat:no-repeat;pointer-events:none}

.pdf-doc-scanner .ai-panel{position:absolute;z-index:8;left:10px;right:10px;bottom:calc(82px + env(safe-area-inset-bottom));max-height:54dvh;overflow:auto;border:1px solid #ffffff2b;border-radius:18px;background:#090d14f2;padding:12px;backdrop-filter:blur(16px);box-shadow:0 12px 42px #0009}
.pdf-doc-scanner .ai-panel textarea,.pdf-doc-scanner .ai-panel input,.pdf-doc-scanner .ai-panel select{width:100%;min-height:40px;border:1px solid #ffffff28;border-radius:10px;background:#ffffff10;color:#fff;padding:8px 10px;font:inherit;font-size:12px;outline:none}
.pdf-doc-scanner .ai-panel textarea{min-height:66px;resize:vertical}
.pdf-doc-scanner .ai-panel button{min-height:38px;border-radius:10px;padding:7px 10px;font-size:11px;font-weight:700}
.pdf-doc-scanner .ai-edit-stage{position:absolute;inset:0;display:grid;place-items:center;padding:calc(66px + env(safe-area-inset-top)) 12px calc(82px + env(safe-area-inset-bottom));background:#000;z-index:7}
.pdf-doc-scanner .ai-edit-frame{position:relative;max-width:calc(100vw - 24px);max-height:calc(100dvh - 170px);overflow:hidden;touch-action:none;background:#111;border:1px solid #ffffff30;border-radius:4px}
.pdf-doc-scanner .ai-edit-frame img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none}
.pdf-doc-scanner .ai-region-box{position:absolute;border:2px solid #44e58f;background:#44e58f24;box-shadow:0 0 0 9999px #0006;pointer-events:none}

.pdf-doc-scanner .image-viewer{position:absolute;inset:0;z-index:12;display:flex;flex-direction:column;background:#080b10;padding:calc(6px + env(safe-area-inset-top)) 10px calc(8px + env(safe-area-inset-bottom));}
.pdf-doc-scanner .viewer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:48px;flex-shrink:0;}
.pdf-doc-scanner .viewer-head button,.pdf-doc-scanner .viewer-zoom button,.pdf-doc-scanner .viewer-actions button{min-height:38px;min-width:40px;border:1px solid #ffffff20;border-radius:11px;background:#ffffff0d;color:#fff;padding:6px 10px;font:inherit;font-size:11px;font-weight:700;}
.pdf-doc-scanner .viewer-image-stage{min-height:0;flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;margin:8px 0;touch-action:pan-x pan-y pinch-zoom;background:#111720;border:1px solid #ffffff18;border-radius:14px;}
.pdf-doc-scanner .viewer-image-wrap{flex:0 0 auto;display:grid;place-items:center;transition:width .15s ease,height .15s ease;}
.pdf-doc-scanner .viewer-image-wrap img{display:block;width:100%;height:100%;object-fit:contain;user-select:none;-webkit-user-drag:none;}
.pdf-doc-scanner .viewer-bottom{flex-shrink:0;display:flex;flex-direction:column;gap:8px;}
.pdf-doc-scanner .viewer-zoom,.pdf-doc-scanner .viewer-actions{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:7px;}
.pdf-doc-scanner .viewer-actions button.primary{background:#087be8;border-color:#087be8;}
.pdf-doc-scanner .viewer-adjustments{max-height:30dvh;overflow:auto;border:1px solid #ffffff20;border-radius:14px;background:#111923;padding:10px;}
.pdf-doc-scanner .viewer-slider{display:grid;grid-template-columns:78px 1fr 34px;align-items:center;gap:8px;margin:6px 0;font-size:11px;}
.pdf-doc-scanner .viewer-slider input{width:100%;accent-color:#34d399;}
.pdf-doc-scanner .viewer-adjust-actions{position:sticky;bottom:-10px;z-index:2;display:flex;justify-content:flex-end;gap:8px;margin:10px -10px -10px;padding:10px;background:#111923;border-top:1px solid #ffffff18;}
.pdf-doc-scanner .viewer-adjust-actions button{min-height:40px;border:1px solid #ffffff28;border-radius:10px;background:#ffffff0d;color:#fff;padding:7px 14px;font:inherit;font-size:12px;font-weight:800;}
.pdf-doc-scanner .viewer-adjust-actions button.primary{background:#087be8;border-color:#087be8;color:#fff;}
.pdf-doc-scanner .fullscreen-help{position:absolute;z-index:15;top:calc(58px + env(safe-area-inset-top));left:12px;right:12px;border:1px solid #ffffff28;border-radius:16px;background:#0b111bf5;padding:14px;box-shadow:0 12px 40px #000b;font-size:12px;line-height:2;}

.pdf-doc-scanner button:focus-visible{outline:2px solid #80caff;outline-offset:3px}\n@media(max-width:430px){.pdf-doc-scanner .bar.top{padding-left:5px;padding-right:5px}.pdf-doc-scanner .bar.top .tool{width:36px;height:36px;min-width:36px}}\n@media(max-width:360px){.pdf-doc-scanner .bar.top .tool{width:33px;height:33px;min-width:33px}}
`;

export const PdfDocumentScanner: React.FC<Props> = ({ onCancel, onComplete, onSelectFile }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement>(null);
  const cameraCropRef = useRef<CoverCrop>({ x: 0, y: 0, width: 1, height: 1 });
  const aiDrawStartRef = useRef<ScanPoint | null>(null);
  const aiEditModeRef = useRef(false);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingWorkerRef = useRef<PendingRequest | null>(null);
  const requestIdRef = useRef(0);
  const workerBusyRef = useRef(false);
  const cameraReadyRef = useRef(false);
  const captureRunningRef = useRef(false);
  const captureRequestedRef = useRef(false);
  const pauseDetectionRef = useRef(false);
  const autoStateRef = useRef<AutoCaptureState>(INITIAL_AUTO_CAPTURE_STATE);
  const manualCornersRef = useRef<ScanCorners>(copyQuad(DEFAULT_SCAN_CORNERS));
  const scanModeRef = useRef<'auto' | 'manual'>('auto');
  const defaultFilterRef = useRef<ScanFilter>('color');
  const editingPageIndexRef = useRef<number | null>(null);
  const detectionQuadRef = useRef<ScanCorners | null>(null);
  const detectionStateRef = useRef<DetectionState>('search');
  const pagesRef = useRef<ScanPage[]>([]);
  const captureRef = useRef<() => Promise<void>>(async () => undefined);
  const requestWorkerRef = useRef<(payload: WorkerPayload, transfer?: Transferable[]) => Promise<WorkerResponse>>(
    () => Promise.reject(new Error('موتور پردازش اسکن آماده نیست.')),
  );
  const cornerDragRef = useRef<{ index: number; pointerId: number } | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('opening');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('environment');
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
  const [scanMode, setScanMode] = useState<'auto' | 'manual'>('auto');
  const [manualCorners, setManualCorners] = useState<ScanCorners>(copyQuad(DEFAULT_SCAN_CORNERS));
  const [detectionState, setDetectionState] = useState<DetectionState>('search');
  const [detectionQuad, setDetectionQuad] = useState<ScanCorners | null>(null);
  const [captureProgress, setCaptureProgress] = useState(0);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [pagePanelOpen, setPagePanelOpen] = useState(false);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [defaultFilter, setDefaultFilter] = useState<ScanFilter>('color');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [flashCapture, setFlashCapture] = useState(false);
  const [editingPageIndex, setEditingPageIndex] = useState<number | null>(null);
  const [loupePoint, setLoupePoint] = useState<ScanPoint | null>(null);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiEditMode, setAiEditMode] = useState(false);
  const [aiRegion, setAiRegion] = useState<AiRegion | null>(null);
  const [aiPrompt, setAiPrompt] = useState('این سند و بخش انتخاب‌شده را بررسی کن. متن دقیق داخل کادر را بخوان و برای ویرایش راهنمایی بده.');
  const [aiReplacement, setAiReplacement] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiProvider, setAiProvider] = useState<AiProvider>('default');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiUndo, setAiUndo] = useState<{ pageId: string; blob: Blob; baseOutputBlob: Blob; adjustments: ImageAdjustments } | null>(null);
  const [viewerPageIndex, setViewerPageIndex] = useState<number | null>(null);
  const [viewerZoom, setViewerZoom] = useState(1);
  const [viewerEditorOpen, setViewerEditorOpen] = useState(false);
  const [viewerAdjustments, setViewerAdjustments] = useState<ImageAdjustments>({ ...DEFAULT_IMAGE_ADJUSTMENTS });
  const [fullscreenHelpOpen, setFullscreenHelpOpen] = useState(false);

  // The refs keep the camera/worker loop stable while the UI switches modes or filters.
  scanModeRef.current = scanMode;
  defaultFilterRef.current = defaultFilter;
  editingPageIndexRef.current = editingPageIndex;
  detectionQuadRef.current = detectionQuad;
  manualCornersRef.current = manualCorners;
  aiEditModeRef.current = aiEditMode;

  const replacePages = useCallback((next: ScanPage[] | ((previous: ScanPage[]) => ScanPage[])) => {
    const value = typeof next === 'function' ? next(pagesRef.current) : next;
    pagesRef.current = value;
    setPages(value);
  }, []);

  const runWorker = useCallback((payload: WorkerPayload, transfer: Transferable[] = []) => new Promise<WorkerResponse>((resolve, reject) => {
    const worker = workerRef.current;
    if (!worker) {
      reject(new Error('موتور پردازش اسکن آماده نیست؛ دوباره اسکنر را باز کنید.'));
      return;
    }
    if (workerBusyRef.current) {
      reject(new Error('پردازش قبلی هنوز تمام نشده است.'));
      return;
    }
    const id = ++requestIdRef.current;
    workerBusyRef.current = true;
    pendingWorkerRef.current = { id, resolve, reject };
    try {
      worker.postMessage({ ...payload, id }, transfer);
    } catch (reason) {
      workerBusyRef.current = false;
      pendingWorkerRef.current = null;
      reject(reason instanceof Error ? reason : new Error('ارسال فریم به موتور اسکن ناموفق بود.'));
    }
  }), []);

  requestWorkerRef.current = runWorker;

  const processSource = useCallback(async (sourceBlob: Blob, corners: ScanCorners, filter: ScanFilter) => {
    pauseDetectionRef.current = true;
    try {
      for (let attempt = 0; workerBusyRef.current && attempt < 100; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 12));
      }
      if (workerBusyRef.current) throw new Error('موتور اسکن پاسخ نداد؛ دوباره تلاش کنید.');
      const input = await blobToImageData(sourceBlob);
      const response = await requestWorkerRef.current({
        type: 'process', width: input.width, height: input.height,
        pixels: input.image.data.buffer, corners, filter,
      }, [input.image.data.buffer]);
      if (response.type === 'error') throw new Error(response.message || 'پردازش تصویر ناموفق بود.');
      const outputBlob = await responseBlob(response);
      return {
        outputBlob,
        outputWidth: response.width || 0,
        outputHeight: response.height || 0,
      };
    } finally {
      pauseDetectionRef.current = false;
    }
  }, []);

  const capturePhoto = useCallback(async () => {
    if (!cameraReadyRef.current || captureRunningRef.current) return;
    if (scanModeRef.current === 'auto' && detectionStateRef.current !== 'ready') {
      setFeedback('هنوز چهار گوشهٔ واضحی از برگه تشخیص داده نشده است؛ کادر را دستی تنظیم کنید یا کمی زاویه و فاصله را تغییر دهید.');
      return;
    }
    if (workerBusyRef.current) {
      captureRequestedRef.current = true;
      return;
    }
    captureRequestedRef.current = false;
    captureRunningRef.current = true;
    pauseDetectionRef.current = true;
    setProcessing(true);
    setFeedback('');
    try {
      const video = videoRef.current;
      if (!cameraReadyRef.current || !video || video.videoWidth < 2 || video.videoHeight < 2) throw new Error('تصویر دوربین هنوز آماده نیست.');
      // Keep a full-resolution JPEG for review/manual re-cropping. The worker input
      // is independently downscaled to the 2200px processing limit for mobile safety.
      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = video.videoWidth;
      sourceCanvas.height = video.videoHeight;
      const sourceContext = sourceCanvas.getContext('2d', { alpha: false });
      if (!sourceContext) throw new Error('دریافت تصویر اصلی دوربین ناموفق بود.');
      sourceContext.drawImage(video, 0, 0, sourceCanvas.width, sourceCanvas.height);
      const sourceBlob = await canvasBlob(sourceCanvas, 0.94);
      const sourceWidth = sourceCanvas.width;
      const sourceHeight = sourceCanvas.height;
      sourceCanvas.width = 1;
      sourceCanvas.height = 1;
      const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('دریافت تصویر برای پردازش ناموفق بود.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const inputWidth = canvas.width;
      const inputHeight = canvas.height;
      const image = context.getImageData(0, 0, inputWidth, inputHeight);
      const previewCorners = scanModeRef.current === 'manual'
        ? copyQuad(manualCornersRef.current)
        : copyQuad(autoStateRef.current.smooth || detectionQuadRef.current || manualCornersRef.current);
      // Detection/manual coordinates belong to the full-screen cover crop. Map
      // them back to the original sensor frame before perspective correction.
      const corners = mapCropQuadToSource(previewCorners, cameraCropRef.current);
      canvas.width = 1;
      canvas.height = 1;
      const response = await requestWorkerRef.current({
        type: 'process',
        width: inputWidth,
        height: inputHeight,
        pixels: image.data.buffer,
        corners,
        filter: defaultFilterRef.current,
      }, [image.data.buffer]);
      if (response.type === 'error') throw new Error(response.message || 'پردازش عکس ناموفق بود.');
      const outputBlob = await responseBlob(response);
      const page: ScanPage = {
        id: crypto.randomUUID(),
        sourceBlob,
        sourceUrl: URL.createObjectURL(sourceBlob),
        outputBlob,
        outputUrl: URL.createObjectURL(outputBlob),
        baseOutputBlob: outputBlob,
        adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS },
        sourceWidth,
        sourceHeight,
        outputWidth: response.width || 1,
        outputHeight: response.height || 1,
        corners,
        filter: defaultFilterRef.current,
      };
      replacePages((previous) => [...previous, page]);
      setActivePageIndex(pagesRef.current.length - 1);
      setFlashCapture(true);
      window.setTimeout(() => setFlashCapture(false), 170);
      try { navigator.vibrate?.(45); } catch {}
      setFeedback('صفحه ' + pagesRef.current.length + ' ثبت شد؛ صفحه بعد را مقابل دوربین قرار دهید.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'گرفتن عکس سند ناموفق بود.');
    } finally {
      setProcessing(false);
      captureRunningRef.current = false;
      pauseDetectionRef.current = false;
      if (captureRequestedRef.current) window.setTimeout(() => { void captureRef.current(); }, 0);
    }
  }, [replacePages]);

  captureRef.current = capturePhoto;

  useEffect(() => {
    let cancelled = false;
    let animationFrame = 0;
    let localStream: MediaStream | null = null;
    setCameraStatus('opening');
    setCameraError('');
    cameraReadyRef.current = false;
    setCameraReady(false);
    setFeedback('');

    const worker = new Worker(new URL('../lib/documentScanner.worker.ts', import.meta.url), {
      type: 'module',
      name: 'pdf-document-scanner-opencv',
    });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const pending = pendingWorkerRef.current;
      if (!pending || response.id !== pending.id) return;
      pendingWorkerRef.current = null;
      workerBusyRef.current = false;
      if (response.type === 'error') pending.reject(new Error(response.message || 'پردازش اسکن ناموفق بود.'));
      else pending.resolve(response);
    };
    worker.onerror = () => {
      const pending = pendingWorkerRef.current;
      pendingWorkerRef.current = null;
      workerBusyRef.current = false;
      pending?.reject(new Error('بارگذاری OpenCV و WebAssembly ناموفق بود؛ انتخاب فایل را استفاده کنید.'));
    };

    const openCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('مرورگر از دوربین زنده پشتیبانی نمی‌کند؛ انتخاب فایل را استفاده کنید.');
        const portraitViewport = window.innerHeight >= window.innerWidth;
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: cameraFacing },
            width: { ideal: portraitViewport ? 1440 : 1920 },
            height: { ideal: portraitViewport ? 1920 : 1440 },
            aspectRatio: { ideal: portraitViewport ? 3 / 4 : 4 / 3 },
          },
        });
        if (cancelled) {
          localStream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = localStream;
        setTorchEnabled(false);
        const track = localStream.getVideoTracks()[0] as TorchTrack | undefined;
        setTorchAvailable(Boolean(track?.getCapabilities?.().torch));
        setCameraStatus('live');
        // React may commit the live camera surface after the current task. Wait
        // for the mounted element instead of assuming one animation frame is enough.
        let video: HTMLVideoElement | null = null;
        for (let attempt = 0; attempt < 30 && !video && !cancelled; attempt += 1) {
          video = videoRef.current;
          if (!video) await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        }
        if (cancelled) return;
        if (!video) throw new Error('نمایش زنده دوربین آماده نشد؛ دوباره اسکنر را باز کنید.');
        await attachCameraPreview(video, localStream);
        if (cancelled) return;
        cameraReadyRef.current = true;
        setCameraReady(true);
        setVideoSize({ width: video.videoWidth, height: video.videoHeight });
      } catch (reason) {
        if (cancelled) return;
        const name = reason instanceof Error ? reason.name : '';
        const message = name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'اجازه دسترسی به دوربین رد شده است. مجوز Camera را در تنظیمات مرورگر فعال کنید یا «انتخاب فایل» را بزنید.'
          : name === 'NotFoundError' || name === 'DevicesNotFoundError'
            ? 'دوربینی در این دستگاه پیدا نشد. سند را از فایل‌ها انتخاب کنید.'
            : reason instanceof Error ? reason.message : 'باز کردن دوربین ناموفق بود.';
        setCameraError(message);
        setCameraStatus('error');
        localStream?.getTracks().forEach((track) => track.stop());
        worker.terminate();
        workerRef.current = null;
      }
    };

    const inspectFrame = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      if (cameraReadyRef.current && video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && video.videoWidth > 0 && video.videoHeight > 0) {
        const viewport = document.querySelector('.pdf-doc-scanner .stage-frame')?.getBoundingClientRect();
        cameraCropRef.current = getCoverCrop(video.videoWidth, video.videoHeight,
          viewport?.width || window.innerWidth || video.videoWidth,
          viewport?.height || window.innerHeight || video.videoHeight);
      }
      if (cameraReadyRef.current && video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && video.videoWidth > 0 && video.videoHeight > 0
        && scanModeRef.current === 'auto' && editingPageIndexRef.current === null
        && !aiEditModeRef.current && !pauseDetectionRef.current && !workerBusyRef.current && !captureRunningRef.current
        && !captureRequestedRef.current) {
        const canvas = detectCanvasRef.current || document.createElement('canvas');
        detectCanvasRef.current = canvas;
        const crop = cameraCropRef.current;
        const cropX = crop.x * video.videoWidth;
        const cropY = crop.y * video.videoHeight;
        const cropWidth = crop.width * video.videoWidth;
        const cropHeight = crop.height * video.videoHeight;
        const scale = Math.min(1, 480 / Math.max(cropWidth, cropHeight));
        canvas.width = Math.max(120, Math.round(cropWidth * scale));
        canvas.height = Math.max(120, Math.round(cropHeight * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context) {
          try {
            context.drawImage(video, cropX, cropY, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            const response = await requestWorkerRef.current({
              type: 'detect',
              width: canvas.width,
              height: canvas.height,
              pixels: image.data.buffer,
            }, [image.data.buffer]);
            const result = stepAutoCapture({
              quad: response.type === 'detected' ? response.quad || null : null,
              confidence: response.type === 'detected' ? response.confidence || 0 : 0,
              sharp: response.sharp || 0,
              sig: response.sig ? Array.from(response.sig) : [],
            }, performance.now(), autoStateRef.current);
            autoStateRef.current = result.next;
            detectionStateRef.current = result.state;
            setDetectionState(result.state);
            setDetectionQuad(result.state === 'ready' || result.state === 'done' ? result.quad || null : null);
            setCaptureProgress(result.progress || 0);
            if (result.shoot) captureRequestedRef.current = true;
          } catch (reason) {
            const message = reason instanceof Error ? reason.message : 'تشخیص سند ناموفق بود.';
            setCameraError(message);
            setCameraStatus('error');
            cameraReadyRef.current = false;
            localStream?.getTracks().forEach((track) => track.stop());
          }
        }
      }
      if (captureRequestedRef.current && !workerBusyRef.current && !captureRunningRef.current) {
        window.setTimeout(() => { void captureRef.current(); }, 0);
      }
      if (!cancelled) animationFrame = window.requestAnimationFrame(inspectFrame);
    };

    void openCamera().then(() => {
      if (!cancelled) animationFrame = window.requestAnimationFrame(inspectFrame);
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(animationFrame);
      cameraReadyRef.current = false;
      setCameraReady(false);
      localStream?.getTracks().forEach((track) => track.stop());
      if (streamRef.current === localStream) streamRef.current = null;
      worker.terminate();
      if (workerRef.current === worker) workerRef.current = null;
      const pending = pendingWorkerRef.current;
      pendingWorkerRef.current = null;
      workerBusyRef.current = false;
      pending?.reject(new Error('اسکنر بسته شد.'));
    };
  }, [cameraFacing]);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const video = videoRef.current;
    if (video?.videoWidth && video?.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    } else if (videoSize.width && videoSize.height) {
      canvas.width = videoSize.width;
      canvas.height = videoSize.height;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const previewQuad = scanMode === 'manual'
      ? manualCorners
      : (detectionState === 'ready' || detectionState === 'done' ? detectionQuad : null);
    if (!previewQuad) return;
    const quad = mapCropQuadToSource(previewQuad, cameraCropRef.current);
    context.beginPath();
    quad.forEach((point, index) => {
      const x = point.x * canvas.width;
      const y = point.y * canvas.height;
      if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
    });
    context.closePath();
    context.fillStyle = scanMode === 'manual' ? 'rgba(59,130,246,.12)' : 'rgba(74,222,128,.10)';
    context.fill();
    context.strokeStyle = scanMode === 'manual' ? '#60a5fa' : '#4ade80';
    context.lineWidth = Math.max(3, canvas.width / 480);
    context.stroke();
    if (scanMode === 'manual') {
      quad.forEach((point) => {
        context.beginPath();
        context.arc(point.x * canvas.width, point.y * canvas.height, Math.max(14, canvas.width / 70), 0, Math.PI * 2);
        context.fillStyle = '#087be8';
        context.fill();
        context.strokeStyle = '#fff';
        context.lineWidth = 3;
        context.stroke();
      });
    }
  }, [detectionQuad, detectionState, manualCorners, scanMode, videoSize]);

  const setCorners = (next: ScanCorners) => {
    const copy = copyQuad(next);
    manualCornersRef.current = copy;
    setManualCorners(copy);
  };

  const handleLiveCorner = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0.01, 0.99);
    const y = clamp((event.clientY - rect.top) / rect.height, 0.01, 0.99);
    if (event.type === 'pointerdown') {
      const nearest = manualCornersRef.current.reduce((best, point, index) => {
        const distance = Math.hypot(point.x - x, point.y - y);
        return distance < best.distance ? { index, distance } : best;
      }, { index: -1, distance: Number.POSITIVE_INFINITY });
      if (nearest.distance > 0.16) return;
      cornerDragRef.current = { index: nearest.index, pointerId: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
    const drag = cornerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = copyQuad(manualCornersRef.current);
    next[drag.index] = { x, y };
    setCorners(next);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0] as TorchTrack | undefined;
    if (!track?.applyConstraints) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as unknown as MediaTrackConstraintSet] });
      setTorchEnabled(next);
    } catch {
      setFeedback('چراغ این دوربین از طریق مرورگر قابل کنترل نیست.');
      setTorchAvailable(false);
    }
  };

  const processPage = async (index: number, corners: ScanCorners, filter: ScanFilter) => {
    const page = pagesRef.current[index];
    if (!page || processing) return;
    setProcessing(true);
    pauseDetectionRef.current = true;
    try {
      for (let attempt = 0; workerBusyRef.current && attempt < 100; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 12));
      }
      if (workerBusyRef.current) throw new Error('موتور اسکن پاسخ نداد؛ دوباره تلاش کنید.');
      const input = await blobToImageData(page.sourceBlob);
      const response = await requestWorkerRef.current({
        type: 'process', width: input.width, height: input.height,
        pixels: input.image.data.buffer, corners, filter,
      }, [input.image.data.buffer]);
      if (response.type === 'error') throw new Error(response.message || 'پردازش صفحه ناموفق بود.');
      const outputBlob = await responseBlob(response);
      const outputUrl = URL.createObjectURL(outputBlob);
      const latest = pagesRef.current[index];
      if (latest) URL.revokeObjectURL(latest.outputUrl);
      replacePages((previous) => previous.map((item, current) => current === index
        ? { ...item, corners: copyQuad(corners), filter, outputBlob, outputUrl,
          baseOutputBlob: outputBlob, adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS },
          outputWidth: response.width || 1, outputHeight: response.height || 1 }
        : item));
      setFeedback('تغییرات صفحه ذخیره شد.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'اعمال تغییرات صفحه ناموفق بود.');
    } finally {
      setProcessing(false);
      pauseDetectionRef.current = false;
    }
  };

  const selectFilter = (filter: ScanFilter) => {
    setDefaultFilter(filter);
    setFilterPanelOpen(false);
    if (pages.length) void processPage(activePageIndex, pages[activePageIndex].corners, filter);
  };

  const editPageCorner = (event: React.PointerEvent<SVGSVGElement>) => {
    if (editingPageIndex === null) return;
    const page = pagesRef.current[editingPageIndex];
    if (!page) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0.01, 0.99);
    const y = clamp((event.clientY - rect.top) / rect.height, 0.01, 0.99);
    if (event.type === 'pointerdown') {
      const nearest = page.corners.reduce((best, point, index) => {
        const distance = Math.hypot(point.x - x, point.y - y);
        return distance < best.distance ? { index, distance } : best;
      }, { index: -1, distance: Number.POSITIVE_INFINITY });
      if (nearest.distance > 0.2) return;
      cornerDragRef.current = { index: nearest.index, pointerId: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    }
    const drag = cornerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = copyQuad(page.corners);
    next[drag.index] = { x, y };
    replacePages((previous) => previous.map((item, index) => index === editingPageIndex
      ? { ...item, corners: next } : item));
    setLoupePoint({ x, y });
  };

  const finishPageCornerEdit = () => {
    const drag = cornerDragRef.current;
    if (!drag || editingPageIndex === null) return;
    cornerDragRef.current = null;
    const page = pagesRef.current[editingPageIndex];
    if (page) void processPage(editingPageIndex, page.corners, page.filter);
    setLoupePoint(null);
  };

  const deletePage = (index: number) => {
    const page = pagesRef.current[index];
    if (!page) return;
    URL.revokeObjectURL(page.sourceUrl);
    URL.revokeObjectURL(page.outputUrl);
    replacePages((previous) => previous.filter((_, current) => current !== index));
    setActivePageIndex(Math.max(0, Math.min(index, pages.length - 2)));
    if (editingPageIndex === index) setEditingPageIndex(null);
  };

  const movePage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    replacePages((previous) => {
      const next = [...previous];
      const [page] = next.splice(index, 1);
      next.splice(target, 0, page);
      return next;
    });
    setActivePageIndex(target);
  };

  const rotatePage = async (index: number) => {
    const page = pages[index];
    if (!page || processing) return;
    setProcessing(true);
    try {
      const bitmap = await createImageBitmap(page.outputBlob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.height;
      canvas.height = bitmap.width;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) {
        bitmap.close();
        throw new Error('چرخش صفحه ناموفق بود.');
      }
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(Math.PI / 2);
      context.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
      bitmap.close();
      const rotatedWidth = canvas.width;
      const rotatedHeight = canvas.height;
      const blob = await canvasBlob(canvas, 0.85);
      canvas.width = 1;
      canvas.height = 1;
      const url = URL.createObjectURL(blob);
      URL.revokeObjectURL(page.outputUrl);
      replacePages((previous) => previous.map((item, current) => current === index
        ? { ...item, outputBlob: blob, outputUrl: url, baseOutputBlob: blob,
          adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS }, outputWidth: rotatedWidth, outputHeight: rotatedHeight }
        : item));
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'چرخش صفحه ناموفق بود.');
    } finally {
      setProcessing(false);
    }
  };

  const finishScan = async () => {
    if (saving || processing) return;
    if (!pages.length) {
      setFeedback('برای ساخت PDF ابتدا حداقل یک صفحه اسکن کنید.');
      return;
    }
    setSaving(true);
    setFeedback('در حال ساخت PDF چندصفحه‌ای…');
    try {
      let bytes = await makePdf(pages);
      if (bytes.byteLength > MAX_PDF_BYTES) bytes = await makePdf(pages, 1600, 0.76);
      if (bytes.byteLength > MAX_PDF_BYTES) bytes = await makePdf(pages, 1200, 0.66);
      if (bytes.byteLength > MAX_PDF_BYTES) {
        throw new Error('حجم PDF از سقف ۲۰ مگابایت آرشیو تلگرام بیشتر است؛ صفحات را در چند فایل جداگانه بسازید.');
      }
      const pdfBuffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(pdfBuffer).set(bytes);
      const file = new File([pdfBuffer], 'PDF-Studio-Scan-' + new Date().toISOString().replace(/[:.]/g, '-') + '.pdf', {
        type: 'application/pdf', lastModified: Date.now(),
      });
      await onComplete(file);
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'ساخت PDF چندصفحه‌ای ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  const closeScanner = () => {
    pagesRef.current.forEach((page) => {
      URL.revokeObjectURL(page.sourceUrl);
      URL.revokeObjectURL(page.outputUrl);
    });
    pagesRef.current = [];
    onCancel();
  };

  useEffect(() => () => {
    pagesRef.current.forEach((page) => {
      URL.revokeObjectURL(page.sourceUrl);
      URL.revokeObjectURL(page.outputUrl);
    });
    pagesRef.current = [];
  }, []);

  const activePage = pages[activePageIndex];
  const viewerPage = viewerPageIndex === null ? undefined : pages[viewerPageIndex];
  const openImageViewer = (index: number) => {
    const page = pagesRef.current[index];
    if (!page) return;
    setActivePageIndex(index);
    setViewerPageIndex(index);
    setViewerZoom(1);
    setViewerEditorOpen(false);
    setViewerAdjustments({ ...(page.adjustments || DEFAULT_IMAGE_ADJUSTMENTS) });
    setPagePanelOpen(false);
    setFilterPanelOpen(false);
    setAiPanelOpen(false);
  };
  const applyViewerAdjustments = async () => {
    const index = viewerPageIndex;
    const page = index === null ? undefined : pagesRef.current[index];
    if (index === null || !page || processing) return;
    setProcessing(true);
    try {
      const adjustedBlob = await adjustImageBlob(page.baseOutputBlob || page.outputBlob, viewerAdjustments);
      const adjustedUrl = URL.createObjectURL(adjustedBlob);
      URL.revokeObjectURL(page.outputUrl);
      replacePages(previous => previous.map((item, current) => current === index
        ? { ...item, outputBlob: adjustedBlob, outputUrl: adjustedUrl, adjustments: { ...viewerAdjustments } }
        : item));
      setViewerEditorOpen(false);
      setFeedback('تنظیم رنگ روی نسخه اسکن اعمال شد؛ تصویر اصلی محفوظ است.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'تنظیم رنگ تصویر ناموفق بود.');
    } finally {
      setProcessing(false);
    }
  };
  const iosDevice = typeof navigator !== 'undefined'
    && (/iPhone|iPad|iPod/i.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const standaloneMode = typeof window !== 'undefined'
    && (window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true);
  const aspect = videoSize.width > 0 && videoSize.height > 0 ? videoSize.width / videoSize.height : 16 / 9;
  const progressStyle = { '--scan-progress': Math.round(captureProgress * 100) + '%' } as React.CSSProperties;
  const editAspect = activePage?.sourceWidth && activePage?.sourceHeight
    ? activePage.sourceWidth / activePage.sourceHeight : aspect;

  const editFrameStyle: React.CSSProperties = {
    aspectRatio: String(editAspect),
    width: 'min(calc(100vw - 24px), calc((100dvh - 170px) * ' + editAspect.toFixed(5) + '))',
    maxHeight: 'calc(100dvh - 170px)',
  };
  const aiEditFrameStyle: React.CSSProperties = {
    aspectRatio: String(activePage?.outputWidth && activePage?.outputHeight ? activePage.outputWidth / activePage.outputHeight : editAspect),
    width: 'min(calc(100vw - 24px), calc((100dvh - 170px) * ' + (activePage?.outputWidth && activePage?.outputHeight ? activePage.outputWidth / activePage.outputHeight : editAspect).toFixed(5) + '))',
    maxHeight: 'calc(100dvh - 170px)',
  };

  const getAiImage = async (): Promise<Blob> => {
    if (activePage) return activePage.outputBlob;
    const video = videoRef.current;
    if (!video || video.videoWidth < 2 || video.videoHeight < 2) throw new Error('برای تحلیل، ابتدا دوربین را آماده یا یک صفحه را اسکن کنید.');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('ساخت تصویر برای AI ناموفق بود.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvasBlob(canvas, 0.88);
  };

  const askScannerAi = async () => {
    if (aiBusy) return;
    setAiBusy(true);
    setAiAnswer('');
    try {
      const imageBlob = await getAiImage();
      const dataUrl = await blobToDataUrl(imageBlob);
      const comma = dataUrl.indexOf(',');
      if (comma < 0) throw new Error('تبدیل تصویر برای AI ناموفق بود.');
      const mimeType = imageBlob.type === 'image/png' ? 'image/png' : imageBlob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const regionContext = aiRegion
        ? 'Selected region in normalized page coordinates (0-1000): left=' + Math.round(aiRegion.x * 1000)
          + ', top=' + Math.round(aiRegion.y * 1000) + ', width=' + Math.round(aiRegion.width * 1000)
          + ', height=' + Math.round(aiRegion.height * 1000) + '.'
        : 'No region was selected; analyze the entire visible scanned page.';
      const response = await fetch('/api/ai', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: aiPrompt.trim() || 'این سند را بررسی کن، نوع سند و متن‌های مهم آن را توضیح بده.',
          page_context: 'PDF Studio scanner. ' + regionContext + ' This is a visual assistance request, not a request to persist or upload a file.',
          document_images: [{ data: dataUrl.slice(comma + 1), mime_type: mimeType, page_number: 1 }],
          ...(aiProvider !== 'default' ? { provider: aiProvider } : {}),
        }),
      });
      const payload = await response.json() as { answer?: string; message?: string; error?: string; provider?: string; model?: string };
      if (!response.ok) throw new Error(payload.message || (payload.error === 'AI_NOT_CONFIGURED'
        ? 'ارائه‌دهندهٔ انتخاب‌شده در تنظیمات Cloudflare فعال نیست.'
        : payload.error === 'AI_RATE_LIMITED' ? 'سهمیهٔ AI فعلاً تمام شده است.'
        : 'پاسخ هوش مصنوعی دریافت نشد.'));
      const answer = String(payload.answer || '').trim();
      if (!answer) throw new Error('پاسخ خالی از هوش مصنوعی دریافت شد.');
      setAiAnswer(answer + (payload.provider ? '\n\nارائه‌دهنده: ' + payload.provider + (payload.model ? ' · ' + payload.model : '') : ''));
      const suggestion = answer.match(/(?:متن جایگزین|متن پیشنهادی)\s*[:：]\s*([^\n]+)/i);
      if (suggestion?.[1]) setAiReplacement(suggestion[1].trim().replace(/^["«]|["»]$/g, ''));
    } catch (reason) {
      setAiAnswer(reason instanceof Error ? reason.message : 'ارتباط با دستیار هوش مصنوعی ناموفق بود.');
    } finally {
      setAiBusy(false);
    }
  };

  const applyAiReplacement = async () => {
    if (!activePage || !aiRegion || !aiReplacement.trim()) return;
    try {
      const image = new Image();
      image.src = activePage.outputUrl;
      await new Promise<void>((resolve, reject) => {
        if (image.complete && image.naturalWidth > 0) { resolve(); return; }
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('تصویر صفحه برای ویرایش باز نشد.'));
      });
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('ویرایش تصویر در این مرورگر پشتیبانی نمی‌شود.');
      context.drawImage(image, 0, 0);
      const left = clamp(Math.round(aiRegion.x * canvas.width), 0, canvas.width - 1);
      const top = clamp(Math.round(aiRegion.y * canvas.height), 0, canvas.height - 1);
      const width = clamp(Math.round(aiRegion.width * canvas.width), 1, canvas.width - left);
      const height = clamp(Math.round(aiRegion.height * canvas.height), 1, canvas.height - top);
      const pad = Math.max(2, Math.round(Math.min(width, height) * 0.035));
      const samples: number[][] = [];
      const strideX = Math.max(1, Math.floor(width / 90));
      const strideY = Math.max(1, Math.floor(height / 90));
      const sample = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
        const pixel = context.getImageData(x, y, 1, 1).data;
        samples.push([pixel[0], pixel[1], pixel[2]]);
      };
      for (let x = left; x < left + width; x += strideX) {
        sample(x, top - pad);
        sample(x, top + height + pad);
      }
      for (let y = top; y < top + height; y += strideY) {
        sample(left - pad, y);
        sample(left + width + pad, y);
      }
      const background = samples.length
        ? [0, 1, 2].map(channel => Math.round(samples.reduce((sum, pixel) => sum + pixel[channel], 0) / samples.length))
        : [255, 255, 255];
      context.fillStyle = 'rgb(' + background.join(',') + ')';
      context.fillRect(left, top, width, height);

      const text = aiReplacement.trim().slice(0, 500);
      const availableWidth = Math.max(4, width - pad * 2);
      let fontSize = Math.max(10, Math.min(48, Math.floor(height * 0.55)));
      let lines: string[] = [];
      const makeLines = () => {
        const words = text.split(/\s+/);
        const result: string[] = [];
        let line = '';
        for (const word of words) {
          const candidate = line ? line + ' ' + word : word;
          if (context.measureText(candidate).width > availableWidth && line) {
            result.push(line);
            line = word;
          } else line = candidate;
        }
        if (line) result.push(line);
        return result;
      };
      do {
        context.font = '500 ' + fontSize + 'px Vazirmatn, Arial, sans-serif';
        lines = makeLines();
        if (lines.length * fontSize * 1.18 <= height - pad * 2) break;
        fontSize -= 1;
      } while (fontSize > 9);
      context.fillStyle = (background[0] * 0.299 + background[1] * 0.587 + background[2] * 0.114) > 145 ? '#171717' : '#ffffff';
      context.direction = 'rtl';
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      context.font = '500 ' + fontSize + 'px Vazirmatn, Arial, sans-serif';
      const lineHeight = fontSize * 1.18;
      const totalHeight = lines.length * lineHeight;
      const startY = top + (height - totalHeight) / 2 + lineHeight / 2;
      lines.forEach((line, index) => context.fillText(line, left + width - pad, startY + index * lineHeight, availableWidth));
      const editedBlob = await canvasBlob(canvas, 0.94);
      const editedUrl = URL.createObjectURL(editedBlob);
      setAiUndo({ pageId: activePage.id, blob: activePage.outputBlob,
        baseOutputBlob: activePage.baseOutputBlob, adjustments: { ...activePage.adjustments } });
      URL.revokeObjectURL(activePage.outputUrl);
      replacePages(previous => previous.map(page => page.id === activePage.id
        ? { ...page, outputBlob: editedBlob, outputUrl: editedUrl, baseOutputBlob: editedBlob,
          adjustments: { ...DEFAULT_IMAGE_ADJUSTMENTS }, outputWidth: canvas.width, outputHeight: canvas.height }
        : page));
      // Keep the selected region visible so the user can see what changed
      // and can undo the replacement without drawing the box again.
      setAiPanelOpen(false);
      setAiEditMode(false);
      setFeedback('ویرایش روی نسخهٔ پردازش‌شده اعمال شد؛ تصویر اصلی اسکن دست‌نخورده باقی ماند.');
    } catch (reason) {
      setAiAnswer(reason instanceof Error ? reason.message : 'اعمال ویرایش ناموفق بود.');
    }
  };

  const undoAiReplacement = () => {
    if (!activePage || !aiUndo || aiUndo.pageId !== activePage.id) return;
    const restoredUrl = URL.createObjectURL(aiUndo.blob);
    URL.revokeObjectURL(activePage.outputUrl);
    replacePages(previous => previous.map(page => page.id === activePage.id
      ? { ...page, outputBlob: aiUndo.blob, outputUrl: restoredUrl,
        baseOutputBlob: aiUndo.baseOutputBlob, adjustments: aiUndo.adjustments }
      : page));
    setAiUndo(null);
    setFeedback('آخرین ویرایش AI بازگردانی شد.');
  };

  const startAiRegionSelection = () => {
    if (!activePage) return;
    setAiRegion(null);
    setAiEditMode(true);
    pauseDetectionRef.current = true;
    setAiPanelOpen(false);
  };

  const updateAiRegionFromEvent = (event: React.PointerEvent<HTMLDivElement>) => {
    const frame = event.currentTarget.getBoundingClientRect();
    const point = {
      x: clamp((event.clientX - frame.left) / frame.width, 0, 1),
      y: clamp((event.clientY - frame.top) / frame.height, 0, 1),
    };
    if (event.type === 'pointerdown') {
      aiDrawStartRef.current = point;
      setAiRegion({ x: point.x, y: point.y, width: 0, height: 0 });
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    if (!aiDrawStartRef.current) return;
    setAiRegion(selectionFromPoints(aiDrawStartRef.current, point));
    if (event.type === 'pointerup' || event.type === 'pointercancel') {
      aiDrawStartRef.current = null;
      setAiEditMode(false);
      pauseDetectionRef.current = false;
      setAiPanelOpen(true);
    }
  };

  return createPortal(
    <div className="pdf-doc-scanner" role="dialog" aria-modal="true" aria-label="اسکن سند">
      <style>{css}</style>

      {/* Keep the camera video mounted while editing a captured page. Safari
          detaches the MediaStream if the video node is removed and recreated. */}
      <div className="stage" style={{ visibility: aiEditMode || editingPageIndex !== null ? 'hidden' : 'visible' }}>
        <div className="stage-frame">
          <video ref={videoRef} playsInline muted autoPlay/>
          <canvas
            ref={overlayCanvasRef}
            className="overlay"
            onPointerDown={scanMode === 'manual' ? handleLiveCorner : undefined}
            onPointerMove={scanMode === 'manual' ? handleLiveCorner : undefined}
            onPointerUp={() => { cornerDragRef.current = null; }}
            onPointerCancel={() => { cornerDragRef.current = null; }}
            aria-label="گوشه‌های سند"
          />
        </div>
      </div>

      {aiEditMode && activePage && (
        <div className="ai-edit-stage">
          <div
            className="ai-edit-frame"
            style={aiEditFrameStyle}
            onPointerDown={updateAiRegionFromEvent}
            onPointerMove={updateAiRegionFromEvent}
            onPointerUp={updateAiRegionFromEvent}
            onPointerCancel={updateAiRegionFromEvent}
            aria-label="کادر انتخاب ناحیه برای دستیار هوش مصنوعی"
          >
            <img src={activePage.outputUrl} alt="صفحه اسکن‌شده برای انتخاب ناحیه AI" draggable={false}/>
            {aiRegion && <div className="ai-region-box" style={{
              left: (aiRegion.x * 100) + '%',
              top: (aiRegion.y * 100) + '%',
              width: (aiRegion.width * 100) + '%',
              height: (aiRegion.height * 100) + '%',
            }}/>}
          </div>
          <div className="absolute bottom-[calc(24px+env(safe-area-inset-bottom))] left-1/2 z-[5] flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/80 px-4 py-2 text-xs text-white">
            <Crop size={15}/> دور متن یا بخش موردنظر کادر بکشید
            <button type="button" onClick={() => { setAiEditMode(false); setAiRegion(null); pauseDetectionRef.current = false; }}
              className="mr-2 rounded-full bg-white/15 px-3 py-1">انصراف</button>
          </div>
        </div>
      )}

      {editingPageIndex !== null && activePage && (
        <div className="edit-stage">
          <div className="edit-frame" style={editFrameStyle}>
            <img src={activePage.sourceUrl} alt="تصویر اصلی برای تنظیم برش"/>
            <svg
              viewBox={'0 0 ' + activePage.sourceWidth + ' ' + activePage.sourceHeight}
              className="absolute inset-0 h-full w-full"
              onPointerDown={editPageCorner}
              onPointerMove={editPageCorner}
              onPointerUp={finishPageCornerEdit}
              onPointerCancel={finishPageCornerEdit}
              aria-label="تنظیم چهار گوشه صفحه"
            >
              <polygon
                points={activePage.corners.map((point) =>
                  (point.x * activePage.sourceWidth) + ',' + (point.y * activePage.sourceHeight),
                ).join(' ')}
                fill="rgba(34,197,94,.12)" stroke="#4ade80" strokeWidth="7" strokeLinejoin="round"
              />
              {activePage.corners.map((point, index) => (
                <circle key={index} cx={point.x * activePage.sourceWidth} cy={point.y * activePage.sourceHeight}
                  r={Math.max(18, activePage.sourceWidth / 45)} fill="#087be8" fillOpacity=".85" stroke="#fff" strokeWidth="5"/>
              ))}
            </svg>
          </div>
          {loupePoint && <div className="loupe" style={{
            backgroundImage: 'url(' + activePage.sourceUrl + ')',
            backgroundSize: '300% 300%',
            backgroundPosition: (loupePoint.x * 100) + '% ' + (loupePoint.y * 100) + '%',
          }}/>}
          <div className="absolute bottom-[calc(88px+env(safe-area-inset-bottom))] left-1/2 z-[4] flex -translate-x-1/2 gap-2">
            <button type="button" onClick={() => { void processPage(editingPageIndex, activePage.corners, activePage.filter); setEditingPageIndex(null); }}
              className="min-h-10 rounded-lg bg-emerald-600 px-4 text-xs font-bold">تأیید برش</button>
            <button type="button" onClick={() => setEditingPageIndex(null)}
              className="min-h-10 rounded-lg border border-white/20 bg-black/60 px-4 text-xs">انصراف</button>
          </div>
        </div>
      )}

      {cameraStatus === 'opening' && (
        <div className="status" role="status"><Loader2 size={15} className="ml-1 inline animate-spin"/> در حال باز کردن دوربین و موتور اسکن…</div>
      )}
      {cameraStatus === 'error' && (
        <div className="absolute inset-0 z-[8] grid place-items-center bg-black/90 p-6 text-center">
          <div className="max-w-sm">
            <Camera size={35} className="mx-auto text-blue-300"/>
            <p className="mt-4 font-black">دوربین یا موتور اسکن در دسترس نیست</p>
            <p className="mt-2 text-sm leading-7 text-slate-300">{cameraError}</p>
            <button type="button" onClick={onSelectFile} className="mt-5 min-h-12 rounded-xl bg-blue-600 px-6 text-sm font-bold">انتخاب فایل</button>
            <button type="button" onClick={closeScanner} className="mr-2 mt-5 min-h-12 rounded-xl border border-white/20 px-5 text-sm">بستن</button>
          </div>
        </div>
      )}

      {cameraStatus === 'live' && (
        <>
          <div className="status" role="status" data-scan-state={detectionState} data-scan-mode={scanMode}>
            {processing ? 'در حال اصلاح و رنگ‌پردازی صفحه…' :
              editingPageIndex !== null ? 'چهار گوشه را دقیق تنظیم کنید؛ ذره‌بین گوشه فعال را بزرگ می‌کند.' :
              scanMode === 'manual' ? 'گوشه‌های آبی را روی لبه‌های کاغذ قرار دهید.' :
              detectionState === 'search' ? 'سند را مقابل دوربین قرار دهید؛ تا تشخیص صفحه کادری رسم نمی‌شود.' :
              detectionState === 'partial' ? 'کمی دورتر؛ همه گوشه‌های سند را داخل تصویر بیاورید.' :
              detectionState === 'done' ? 'صفحه ثبت شد؛ سند بعدی را مقابل دوربین قرار دهید.' :
              'دوربین را ثابت نگه دارید؛ ثبت خودکار تا لحظه عکس ادامه دارد.'}
          </div>
          {flashCapture && <div className="pointer-events-none absolute inset-0 z-[6] bg-white/75"/>}

          <div className="bar top">
            <button type="button" className="tool" aria-label="بستن" onClick={closeScanner}><X size={21}/></button>
            <button type="button" className="tool" aria-label="فلاش" disabled={!torchAvailable} onClick={() => void toggleTorch()}>
              <Zap size={19} className={torchEnabled ? 'text-amber-300' : ''}/>
            </button>
            <button type="button" className="tool" aria-label="تعویض دوربین" onClick={() => setCameraFacing((value) => value === 'environment' ? 'user' : 'environment')}>
              <SwitchCamera size={19}/>
            </button>
            <button type="button" className="tool" aria-label="حالت خودکار یا دستی" onClick={() => {
              const next = scanMode === 'auto' ? 'manual' : 'auto';
              scanModeRef.current = next;
              setScanMode(next);
              autoStateRef.current = INITIAL_AUTO_CAPTURE_STATE;
              detectionStateRef.current = 'search';
              setDetectionState('search');
              setDetectionQuad(null);
            }}><Scan size={19} className={scanMode === 'auto' ? 'text-emerald-300' : 'text-blue-300'}/></button>
            <button type="button" className="tool" aria-label="برش دستی صفحه" onClick={() => {
              if (editingPageIndex !== null) setEditingPageIndex(null);
              else if (activePage) setEditingPageIndex(activePageIndex);
              else {
                scanModeRef.current = 'manual';
                detectionStateRef.current = 'search';
                setDetectionState('search');
                setDetectionQuad(null);
                setScanMode('manual');
              }
            }}><Crop size={19}/></button>
            <button type="button" className="tool" aria-label="فیلتر تصویر" onClick={() => { setPagePanelOpen(false); setFilterPanelOpen((value) => !value); }}><SlidersHorizontal size={19}/></button>
            <button type="button" className="tool" aria-label="صفحات اسکن‌شده" onClick={() => { setFilterPanelOpen(false); setPagePanelOpen((value) => !value); }}><ImageIcon size={19}/></button>
            <button type="button" className="tool" aria-label="دستیار هوش مصنوعی" title="دستیار هوش مصنوعی" onClick={() => {
              setPagePanelOpen(false);
              setFilterPanelOpen(false);
              setAiPanelOpen(value => !value);
            }}><Sparkles size={19} className={aiPanelOpen ? 'text-emerald-300' : ''}/></button>
            <button type="button" className="tool" aria-label="پایان و ساخت PDF" disabled={!pages.length || saving} onClick={() => void finishScan()}><Check size={21}/></button>
          </div>

          {pagePanelOpen && (
            <section className="panel" aria-label="مدیریت صفحات">
              <div className="mb-3 flex items-center justify-between">
                <strong className="text-sm">صفحات اسکن‌شده · {pages.length}</strong>
                <button className="tool" aria-label="بستن صفحات" onClick={() => setPagePanelOpen(false)}><X size={17}/></button>
              </div>
              {pages.length === 0 ? <p className="py-5 text-center text-xs text-slate-400">هنوز صفحه‌ای ثبت نشده است.</p> : (
                <div className="flex flex-wrap gap-3">
                  {pages.map((page, index) => (
                    <div key={page.id} className="w-[84px] text-center">
                      <button type="button" onClick={() => openImageViewer(index)} aria-label={'بازکردن بزرگ صفحه ' + (index + 1)}>
                        <img src={page.outputUrl} alt={'صفحه ' + (index + 1)} className={'thumb ' + (index === activePageIndex ? 'active' : '')}/>
                      </button>
                      <div className="mt-1 text-[10px] text-slate-300">صفحه {index + 1}</div>
                      <div className="mt-1 flex justify-center gap-1">
                        <button className="tool !h-8 !w-8 !min-w-8" aria-label="بالا بردن صفحه" disabled={index === 0} onClick={() => movePage(index, -1)}><ChevronRight size={14}/></button>
                        <button className="tool !h-8 !w-8 !min-w-8" aria-label="پایین بردن صفحه" disabled={index === pages.length - 1} onClick={() => movePage(index, 1)}><ChevronLeft size={14}/></button>
                        <button className="tool !h-8 !w-8 !min-w-8" aria-label="چرخش صفحه" onClick={() => void rotatePage(index)}><RotateCcw size={14}/></button>
                        <button className="tool !h-8 !w-8 !min-w-8" aria-label="عکس مجدد یا حذف صفحه" onClick={() => deletePage(index)}><Trash2 size={14}/></button>
                      </div>
                      <div className="mt-1 flex justify-center gap-2">
                        <button type="button" className="text-[10px] text-blue-200" onClick={() => { setActivePageIndex(index); setEditingPageIndex(index); setPagePanelOpen(false); }}>تنظیم برش</button>
                        <button type="button" className="text-[10px] text-amber-200" onClick={() => { deletePage(index); setPagePanelOpen(false); setFeedback('صفحه حذف شد؛ دوباره مقابل دوربین قرار دهید.'); }}>عکس مجدد</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}


          {viewerPage && viewerPageIndex !== null && (
            <section className="image-viewer" role="dialog" aria-modal="true" aria-label="نمایش بزرگ صفحه اسکن‌شده" data-viewer-zoom={viewerZoom}>
              <header className="viewer-head">
                <button type="button" aria-label="بستن نمایش تصویر" onClick={() => { setViewerPageIndex(null); setViewerEditorOpen(false); }}><X size={18}/></button>
                <div className="min-w-0 text-center">
                  <div className="text-sm font-black">صفحه {viewerPageIndex + 1} از {pages.length}</div>
                  <div className="text-[10px] text-slate-400">نمایش بزرگ · نسخه پردازش‌شده</div>
                </div>
                <button type="button" aria-label="بزرگ‌نمایی تصویر" onClick={() => setViewerZoom(value => Math.min(4, Number((value + 0.5).toFixed(1))))}><ZoomIn size={18}/></button>
              </header>
              <div className="viewer-image-stage" onDoubleClick={() => setViewerZoom(value => value > 1 ? 1 : 2)}>
                <div className="viewer-image-wrap" style={{ width: (viewerZoom * 100) + '%', height: (viewerZoom * 100) + '%' }}>
                  <img src={viewerPage.outputUrl} alt={'نمای بزرگ صفحه اسکن‌شده ' + (viewerPageIndex + 1)} draggable={false}/>
                </div>
              </div>
              <div className="viewer-bottom">
                <div className="viewer-zoom">
                  <button type="button" aria-label="کوچک‌نمایی تصویر" onClick={() => setViewerZoom(value => Math.max(1, Number((value - 0.5).toFixed(1))))}><ZoomOut size={17}/></button>
                  <span className="min-w-12 text-center text-xs tabular-nums">{Math.round(viewerZoom * 100)}٪</span>
                  <button type="button" onClick={() => setViewerZoom(1)}>اندازه مناسب صفحه</button>
                </div>
                <div className="viewer-actions">
                  <button type="button" aria-label="ویرایش رنگ تصویر" onClick={() => setViewerEditorOpen(value => !value)}><Palette size={15} className="ml-1 inline"/> تغییر رنگ</button>
                  <button type="button" className="primary" aria-label="ویرایش با هوش مصنوعی" onClick={() => { setViewerPageIndex(null); setViewerEditorOpen(false); setAiPanelOpen(true); setAiRegion(null); }}><Sparkles size={15} className="ml-1 inline"/> هوش مصنوعی</button>
                  <button type="button" onClick={() => { setActivePageIndex(viewerPageIndex); setViewerPageIndex(null); setEditingPageIndex(viewerPageIndex); }}>تنظیم چهار گوشه</button>
                  <button type="button" onClick={() => void rotatePage(viewerPageIndex)} disabled={processing}>چرخش</button>
                </div>
                {viewerEditorOpen && (
                  <section className="viewer-adjustments" aria-label="تنظیم رنگ و نور تصویر">
                    <div className="mb-2 flex items-center justify-between text-xs font-black">
                      <span>تنظیم رنگ و نور</span>
                      <button type="button" onClick={() => setViewerAdjustments({ ...DEFAULT_IMAGE_ADJUSTMENTS })}>بازنشانی</button>
                    </div>
                    {([
                      ['brightness', 'روشنایی تصویر', 65, 140],
                      ['contrast', 'کنتراست تصویر', 65, 150],
                      ['saturation', 'اشباع رنگ تصویر', 0, 180],
                    ] as const).map(([key, label, min, max]) => (
                      <label key={key} className="viewer-slider">
                        <span>{label}</span>
                        <input type="range" min={min} max={max} value={viewerAdjustments[key]}
                          aria-label={label}
                          onChange={event => setViewerAdjustments(previous => ({ ...previous, [key]: Number(event.currentTarget.value) }))}/>
                        <span className="text-left tabular-nums">{viewerAdjustments[key]}</span>
                      </label>
                    ))}
                    <div className="viewer-adjust-actions">
                      <button type="button" onClick={() => setViewerEditorOpen(false)}>انصراف</button>
                      <button type="button" className="primary" aria-label="اعمال تغییرات رنگ" disabled={processing}
                        onClick={() => void applyViewerAdjustments()}>{processing ? 'در حال پردازش…' : 'اعمال تغییرات رنگ'}</button>
                    </div>
                  </section>
                )}
              </div>
            </section>
          )}

          {iosDevice && !standaloneMode && (
            <>
              <button type="button" className="tool absolute left-2 top-[calc(58px+env(safe-area-inset-top))] z-[4]" aria-label="راهنمای تمام‌صفحه"
                onClick={() => setFullscreenHelpOpen(value => !value)}><Info size={17}/></button>
              {fullscreenHelpOpen && (
                <section className="fullscreen-help" role="dialog" aria-label="راهنمای تمام‌صفحه">
                  <div className="mb-2 flex items-center justify-between font-black"><span>بازکردن اسکنر بدون نوار Safari</span>
                    <button type="button" aria-label="بستن راهنما" onClick={() => setFullscreenHelpOpen(false)}><X size={17}/></button>
                  </div>
                  Safari معمولی اجازه پنهان‌کردن نوار آدرس و نوار پایین را به وب‌اپ نمی‌دهد. برای فضای بیشتر: از دکمه اشتراک‌گذاری Safari گزینه «Add to Home Screen / افزودن به صفحه اصلی» را بزنید و سپس برنامه را از آیکن روی صفحه اصلی باز کنید. نوار وضعیت iOS همچنان متعلق به سیستم‌عامل است.
                </section>
              )}
            </>
          )}

          {aiPanelOpen && (
            <section className="ai-panel" aria-label="دستیار هوش مصنوعی PDF Studio">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-black"><Sparkles size={17} className="text-emerald-300"/> دستیار هوشمند سند</div>
                <button type="button" className="tool" aria-label="بستن دستیار هوش مصنوعی" onClick={() => setAiPanelOpen(false)}><X size={17}/></button>
              </div>
              <p className="mb-2 text-[10px] leading-5 text-slate-300">
                تصویر فقط با زدن دکمهٔ تحلیل از طریق AI سایت پردازش می‌شود و در این مرحله در فایل‌منیجر یا پایگاه داده ذخیره نمی‌شود.
              </p>
              <label className="mb-1 block text-[10px] text-slate-300" htmlFor="scanner-ai-provider">موتور هوش مصنوعی</label>
              <select id="scanner-ai-provider" value={aiProvider} onChange={event => setAiProvider(event.currentTarget.value as AiProvider)}>
                <option value="default">پیش‌فرض تنظیم‌شده در سایت</option>
                <option value="cloudflare">Cloudflare AI</option>
                <option value="grok">Grok</option>
                <option value="openai">OpenAI</option>
                <option value="gemini">Gemini</option>
              </select>
              {activePage && (
                <div className="my-2 flex flex-wrap gap-2">
                  <button type="button" className="border border-emerald-400/60 bg-emerald-500/15 text-emerald-100"
                    onClick={startAiRegionSelection}><Crop size={14} className="ml-1 inline"/> انتخاب ناحیه با کادر</button>
                  {aiRegion && <button type="button" className="border border-white/15 bg-white/5" onClick={() => setAiRegion(null)}>حذف کادر</button>}
                  {aiRegion && <span className="self-center text-[10px] text-emerald-200">ناحیه انتخاب شد</span>}
                </div>
              )}
              <label className="mb-1 block text-[10px] text-slate-300" htmlFor="scanner-ai-prompt">درخواست از AI</label>
              <textarea id="scanner-ai-prompt" value={aiPrompt} onChange={event => setAiPrompt(event.currentTarget.value)}
                placeholder="مثلاً متن داخل کادر را بخوان؛ بگو این شماره چیست یا برای جایگزینی متن راهنمایی بده."/>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => void askScannerAi()} disabled={aiBusy}
                  className="flex-1 bg-emerald-600 text-white disabled:opacity-50">
                  {aiBusy ? <Loader2 size={14} className="ml-1 inline animate-spin"/> : <Send size={14} className="ml-1 inline"/>}
                  {aiBusy ? 'در حال تحلیل…' : 'تحلیل تصویر با AI'}
                </button>
              </div>
              {aiAnswer && <div className="mt-2 whitespace-pre-wrap rounded-xl border border-white/10 bg-white/5 p-2 text-xs leading-6 text-slate-100">{aiAnswer}</div>}
              {activePage && aiRegion && (
                <div className="mt-3 border-t border-white/10 pt-3">
                  <label className="mb-1 block text-[10px] text-slate-300" htmlFor="scanner-ai-replacement">متن جدید برای قرارگرفتن در کادر</label>
                  <input id="scanner-ai-replacement" value={aiReplacement} onChange={event => setAiReplacement(event.currentTarget.value)}
                    placeholder="متن جایگزین را دقیق وارد کنید…"/>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void applyAiReplacement()} disabled={!aiReplacement.trim()}
                      className="bg-blue-600 text-white disabled:opacity-40"><Wand2 size={14} className="ml-1 inline"/> اعمال روی نسخه اسکن</button>
                    {aiUndo?.pageId === activePage.id && <button type="button" onClick={undoAiReplacement}
                      className="border border-white/15 bg-white/5"><Undo2 size={14} className="ml-1 inline"/> بازگردانی</button>}
                  </div>
                  <p className="mt-2 text-[10px] leading-5 text-amber-100/80">این کار یک لایه ویرایش‌شده روی نسخه اسکن‌شده می‌سازد؛ تصویر اصلی دوربین حفظ می‌شود. برای اسناد رسمی، متن جایگزین را حتماً با اصل سند تطبیق دهید.</p>
                </div>
              )}
            </section>
          )}

          {filterPanelOpen && (
            <section className="panel" aria-label="فیلترهای اسکن">
              <div className="mb-2 flex items-center justify-between">
                <strong className="text-sm">فیلتر تصویر</strong>
                <button className="tool" aria-label="بستن فیلترها" onClick={() => setFilterPanelOpen(false)}><X size={17}/></button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {FILTERS.map((filter) => (
                  <button key={filter.id} type="button" onClick={() => void selectFilter(filter.id)} aria-pressed={defaultFilter === filter.id}
                    className={'min-h-10 rounded-lg border px-2 text-xs font-bold ' + (defaultFilter === filter.id ? 'border-emerald-300 bg-emerald-500/20 text-emerald-100' : 'border-white/15 bg-white/5')}>
                    {filter.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {feedback && (
            <div data-scan-feedback="true" className="absolute bottom-[calc(94px+env(safe-area-inset-bottom))] left-1/2 z-[3] max-w-[90vw] -translate-x-1/2 rounded-xl bg-black/80 px-3 py-2 text-center text-xs text-slate-100">{feedback}</div>
          )}

          {activePage && editingPageIndex === null && viewerPageIndex === null && (
            <button type="button" className="absolute bottom-[calc(100px+env(safe-area-inset-bottom))] right-3 z-[3] flex items-center gap-2 rounded-xl border border-white/15 bg-black/65 p-1.5"
              onClick={() => openImageViewer(activePageIndex)} aria-label="بازکردن بزرگ آخرین صفحه">
              <img src={activePage.outputUrl} alt="پیش‌نمایش آخرین صفحه" className="h-14 w-11 rounded object-cover"/>
              <span className="pl-1 text-[10px]">صفحه {activePageIndex + 1} از {pages.length}</span>
            </button>
          )}

          <div className="bar bottom">
            <button type="button" className="tool" aria-label="بازنشانی کادر دستی" onClick={() => setCorners(copyQuad(DEFAULT_SCAN_CORNERS))}><RefreshCw size={18}/></button>
            <button type="button" className="shutter" style={progressStyle} aria-label="گرفتن عکس سند"
              disabled={processing || saving || !cameraReady || editingPageIndex !== null}
              onClick={() => { captureRequestedRef.current = true; void captureRef.current(); }}>
              <span className="shutter-inner">{processing ? <Loader2 className="animate-spin" size={25}/> : <Camera size={27}/>}</span>
            </button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
};
