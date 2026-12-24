import React, { useEffect, useRef, useState } from 'react';
import {
  Camera, Check, ChevronLeft, Crop, RefreshCw, RotateCcw, Sun, X, Zap,
} from 'lucide-react';
import {
  DEFAULT_SCAN_CORNERS,
  detectDocumentCorners,
  renderDocumentScanFilter,
  warpDocumentCanvas,
  type ScanCorners,
  type ScanFilter,
  type ScanPoint,
} from '../lib/documentScanner';

type PdfDocumentScannerProps = {
  onCancel: () => void;
  onComplete: (file: File) => void | Promise<void>;
  onFallback: () => void;
};

type CameraStatus = 'opening' | 'live' | 'error';
type CameraFacing = 'environment' | 'user';
type TorchTrack = MediaStreamTrack & {
  getCapabilities?: () => MediaTrackCapabilities & { torch?: boolean };
};

const FILTERS: Array<{ id: ScanFilter; label: string; caption: string }> = [
  { id: 'color', label: 'رنگ طبیعی', caption: 'رنگ و وضوح' },
  { id: 'document', label: 'سند خوانا', caption: 'متن واضح‌تر' },
  { id: 'grayscale', label: 'خاکستری', caption: 'سیاه‌وسفید نرم' },
  { id: 'bw', label: 'متن سیاه‌وسفید', caption: 'کنتراست بالا' },
  { id: 'original', label: 'بدون فیلتر', caption: 'تصویر اصلی' },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const cornersToSvg = (corners: ScanCorners) => corners.map((point) =>
  (point.x * 1000).toFixed(1) + ',' + (point.y * 1000).toFixed(1),
).join(' ');

export const PdfDocumentScanner: React.FC<PdfDocumentScannerProps> = ({
  onCancel, onComplete, onFallback,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalScanCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingCornerRef = useRef<number | null>(null);
  const cornersRef = useRef<ScanCorners>(DEFAULT_SCAN_CORNERS);
  const lastDetectionRef = useRef(0);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('opening');
  const [cameraError, setCameraError] = useState('');
  const [cameraActive, setCameraActive] = useState(true);
  const [cameraSession, setCameraSession] = useState(0);
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('environment');
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });
  const [scanMode, setScanMode] = useState<'auto' | 'manual'>('auto');
  const [corners, setCorners] = useState<ScanCorners>(DEFAULT_SCAN_CORNERS);
  const [detectionConfidence, setDetectionConfidence] = useState(0);
  const [captured, setCaptured] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [filter, setFilter] = useState<ScanFilter>('color');
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [feedback, setFeedback] = useState('');

  const updateCorners = (next: ScanCorners) => {
    cornersRef.current = next;
    setCorners(next);
  };

  const stopCamera = () => {
    const activeStream = streamRef.current;
    streamRef.current = null;
    activeStream?.getTracks().forEach((track) => track.stop());
    setTorchEnabled(false);
  };

  useEffect(() => {
    if (!cameraActive) return undefined;
    let cancelled = false;
    let localStream: MediaStream | null = null;
    setCameraStatus('opening');
    setCameraError('');
    setVideoSize({ width: 0, height: 0 });

    const openCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('مرورگر اجازه دسترسی مستقیم به دوربین را نمی‌دهد. از گزینه دوربین سیستم استفاده کنید.');
        }
        localStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: cameraFacing },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
        });
        if (cancelled) {
          localStream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = localStream;
        const track = localStream.getVideoTracks()[0] as TorchTrack | undefined;
        setTorchAvailable(Boolean(track?.getCapabilities?.().torch));
        const video = videoRef.current;
        if (!video) throw new Error('نمایش زنده دوربین آماده نشد.');
        video.srcObject = localStream;
        await video.play();
        if (cancelled) return;
        setCameraStatus('live');
      } catch (reason) {
        if (cancelled) return;
        const errorName = reason instanceof Error ? reason.name : '';
        const message = errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError'
          ? 'دسترسی دوربین رد شده است. مجوز Camera را در تنظیمات مرورگر فعال کنید.'
          : errorName === 'NotFoundError' || errorName === 'DevicesNotFoundError'
            ? 'دوربین در این دستگاه پیدا نشد.'
            : reason instanceof Error
              ? reason.message
              : 'باز کردن دوربین ناموفق بود.';
        setCameraError(message);
        setCameraStatus('error');
        localStream?.getTracks().forEach((track) => track.stop());
      }
    };

    void openCamera();
    return () => {
      cancelled = true;
      localStream?.getTracks().forEach((track) => track.stop());
      if (streamRef.current === localStream) streamRef.current = null;
    };
  }, [cameraActive, cameraFacing, cameraSession]);

  useEffect(() => {
    if (!cameraActive || cameraStatus !== 'live' || scanMode !== 'auto') return undefined;
    let disposed = false;
    let timeout = 0;

    const inspectFrame = () => {
      if (disposed) return;
      const video = videoRef.current;
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        && video.videoWidth > 0 && video.videoHeight > 0) {
        const canvas = detectionCanvasRef.current || document.createElement('canvas');
        detectionCanvasRef.current = canvas;
        const scale = Math.min(1, 360 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(120, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(120, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (context) {
          try {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const detected = detectDocumentCorners(context.getImageData(0, 0, canvas.width, canvas.height));
            if (detected && detected.confidence >= 0.18) {
              setDetectionConfidence(detected.confidence);
              const previous = cornersRef.current;
              const delta = detected.corners.reduce((largest, point, index) =>
                Math.max(largest, Math.abs(point.x - previous[index].x), Math.abs(point.y - previous[index].y)), 0);
              if (delta > 0.008) updateCorners(detected.corners);
            } else {
              setDetectionConfidence(0);
            }
          } catch {
            setDetectionConfidence(0);
          }
        }
      }
      timeout = window.setTimeout(inspectFrame, 420);
    };

    inspectFrame();
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
    };
  }, [cameraActive, cameraStatus, scanMode]);

  useEffect(() => () => {
    stopCamera();
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
  }, []);

  const onVideoMetadata = () => {
    const video = videoRef.current;
    if (video) setVideoSize({ width: video.videoWidth, height: video.videoHeight });
  };

  const captureDocument = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth < 2 || video.videoHeight < 2) {
      setFeedback('تصویر دوربین هنوز آماده نیست.');
      return;
    }
    setProcessing(true);
    setFeedback('');
    try {
      const scale = Math.min(1, 1900 / Math.max(video.videoWidth, video.videoHeight));
      const captureCanvas = document.createElement('canvas');
      captureCanvas.width = Math.max(2, Math.round(video.videoWidth * scale));
      captureCanvas.height = Math.max(2, Math.round(video.videoHeight * scale));
      const context = captureCanvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('دریافت تصویر دوربین ناموفق بود.');
      context.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);

      const warped = warpDocumentCanvas(captureCanvas, cornersRef.current, 2200);
      originalScanCanvasRef.current = warped;
      const processed = renderDocumentScanFilter(warped, filter);
      outputCanvasRef.current = processed;
      setPreviewUrl(processed.toDataURL('image/jpeg', 0.92));
      setCaptured(true);
      setCameraActive(false);
      setFeedback('برش سند آماده است؛ رنگ را انتخاب کنید یا دوباره عکس بگیرید.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'پردازش تصویر اسکن ناموفق بود.');
    } finally {
      setProcessing(false);
    }
  };

  const changeFilter = (nextFilter: ScanFilter) => {
    const original = originalScanCanvasRef.current;
    if (!original) return;
    setFilter(nextFilter);
    try {
      const processed = renderDocumentScanFilter(original, nextFilter);
      outputCanvasRef.current = processed;
      setPreviewUrl(processed.toDataURL('image/jpeg', 0.92));
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'اعمال فیلتر ناموفق بود.');
    }
  };

  const retake = () => {
    setCaptured(false);
    setPreviewUrl('');
    setFeedback('');
    setCameraActive(true);
    setCameraSession((value) => value + 1);
  };

  const saveScan = async () => {
    const canvas = outputCanvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('ساخت فایل تصویر خروجی ناموفق بود.'));
        }, 'image/jpeg', 0.94);
      });
      const file = new File([blob], 'scan-' + new Date().toISOString().replace(/[:.]/g, '-') + '.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      await onComplete(file);
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'ذخیره اسکن ناموفق بود.');
    } finally {
      setSaving(false);
    }
  };

  const updateDraggedCorner = (event: React.PointerEvent<SVGSVGElement>) => {
    const index = draggingCornerRef.current;
    if (index === null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point: ScanPoint = {
      x: clamp((event.clientX - rect.left) / rect.width, 0.015, 0.985),
      y: clamp((event.clientY - rect.top) / rect.height, 0.015, 0.985),
    };
    const next = [...cornersRef.current] as ScanCorners;
    next[index] = point;
    updateCorners(next);
    setDetectionConfidence(0);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0] as TorchTrack | undefined;
    if (!track?.applyConstraints) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      setFeedback('چراغ این دوربین از طریق مرورگر قابل کنترل نیست.');
      setTorchAvailable(false);
    }
  };

  const stageAspect = videoSize.width > 0 && videoSize.height > 0
    ? videoSize.width / videoSize.height
    : 4 / 3;
  const stageStyle: React.CSSProperties = {
    aspectRatio: String(stageAspect),
    width: 'min(100%, calc(58dvh * ' + stageAspect + '))',
    maxHeight: '58dvh',
  };

  return (
    <div className="fixed inset-0 z-[180] flex flex-col overflow-y-auto bg-slate-950 text-white" dir="rtl" role="dialog" aria-modal="true" aria-label="اسکن هوشمند سند">
      <header className="sticky top-0 z-10 flex min-h-16 items-center justify-between gap-3 border-b border-white/10 bg-slate-950/95 px-3 py-2 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-blue-500/15 text-blue-300"><Camera size={21}/></span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-black">اسکنر هوشمند PDF</h2>
            <p className="mt-0.5 truncate text-[10px] text-slate-400">تشخیص چهار گوشه · اصلاح پرسپکتیو · رنگ و وضوح</p>
          </div>
        </div>
        <button type="button" onClick={onCancel} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/5" aria-label="بستن اسکنر"><X size={19}/></button>
      </header>

      {!captured ? (
        <>
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-3 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-xl border border-white/10 bg-white/5 p-1">
                <button type="button" onClick={() => setScanMode('auto')} aria-pressed={scanMode === 'auto'} className={'rounded-lg px-4 py-2 text-xs font-bold ' + (scanMode === 'auto' ? 'bg-blue-600 text-white' : 'text-slate-300')}>تشخیص خودکار</button>
                <button type="button" onClick={() => setScanMode('manual')} aria-pressed={scanMode === 'manual'} className={'rounded-lg px-4 py-2 text-xs font-bold ' + (scanMode === 'manual' ? 'bg-blue-600 text-white' : 'text-slate-300')}>تنظیم دستی</button>
              </div>
              <div className="flex items-center gap-2">
                {torchAvailable && <button type="button" onClick={() => void toggleTorch()} className={'grid h-10 w-10 place-items-center rounded-xl border ' + (torchEnabled ? 'border-amber-300 bg-amber-400/15 text-amber-200' : 'border-white/10 bg-white/5 text-slate-200')} aria-label="چراغ دوربین"><Zap size={17}/></button>}
                <button type="button" onClick={() => setCameraFacing((value) => value === 'environment' ? 'user' : 'environment')} className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 bg-white/5" aria-label="تعویض دوربین"><RotateCcw size={17}/></button>
              </div>
            </div>

            {cameraStatus === 'opening' && (
              <div className="grid min-h-[48dvh] place-items-center rounded-3xl border border-white/10 bg-slate-900">
                <div className="text-center">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-500/15 text-blue-300"><Camera size={25}/></div>
                  <p className="mt-3 text-sm font-bold">در حال باز کردن دوربین…</p>
                  <p className="mt-1 text-xs text-slate-400">درخواست مجوز دوربین را تأیید کنید.</p>
                </div>
              </div>
            )}

            {cameraStatus === 'error' && (
              <div className="grid min-h-[48dvh] place-items-center rounded-3xl border border-amber-300/20 bg-slate-900 p-5 text-center">
                <div className="max-w-sm">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-400/10 text-amber-200"><Camera size={25}/></div>
                  <h3 className="mt-3 font-black">دوربین در دسترس نیست</h3>
                  <p className="mt-2 text-xs leading-6 text-slate-300">{cameraError}</p>
                  <button type="button" onClick={onFallback} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold"><Camera size={16}/> استفاده از دوربین سیستم</button>
                  <button type="button" onClick={() => { setCameraStatus('opening'); setCameraError(''); setCameraActive(true); setCameraSession((value) => value + 1); }} className="mr-2 mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-xs font-bold"><RefreshCw size={15}/> تلاش مجدد</button>
                </div>
              </div>
            )}

            {cameraStatus === 'live' && (
              <div className="flex flex-1 flex-col gap-3">
                <div className="rounded-3xl border border-white/10 bg-slate-900 p-2 shadow-2xl">
                  <div className="flex min-h-[48dvh] items-center justify-center overflow-hidden rounded-2xl bg-black">
                    <div className="relative overflow-hidden" style={stageStyle}>
                      <video ref={videoRef} onLoadedMetadata={onVideoMetadata} playsInline muted autoPlay className="absolute inset-0 h-full w-full object-fill"/>
                      <svg
                        viewBox="0 0 1000 1000"
                        preserveAspectRatio="none"
                        className="absolute inset-0 h-full w-full"
                        onPointerMove={scanMode === 'manual' ? updateDraggedCorner : undefined}
                        onPointerUp={() => { draggingCornerRef.current = null; }}
                        onPointerCancel={() => { draggingCornerRef.current = null; }}
                        style={{ touchAction: 'none' }}
                        aria-label="گوشه‌های سند"
                      >
                        <polygon points={cornersToSvg(corners)} fill="rgba(34,197,94,.12)" stroke="#4ade80" strokeWidth="7" strokeLinejoin="round"/>
                        {corners.map((point, index) => (
                          <g key={index}>
                            <circle cx={point.x * 1000} cy={point.y * 1000} r="38" fill="#16a34a" fillOpacity=".18" stroke="#4ade80" strokeWidth="7"/>
                            {scanMode === 'manual' && <circle
                              cx={point.x * 1000}
                              cy={point.y * 1000}
                              r="54"
                              fill="transparent"
                              style={{ cursor: 'grab', touchAction: 'none' }}
                              onPointerDown={(event) => {
                                draggingCornerRef.current = index;
                                event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
                                event.preventDefault();
                              }}
                            />}
                          </g>
                        ))}
                      </svg>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className={'h-2.5 w-2.5 rounded-full ' + (detectionConfidence > 0 ? 'bg-emerald-400' : 'bg-amber-400')}/>
                    <span className="font-bold">{scanMode === 'manual' ? 'چهار گوشه را با انگشت جابه‌جا کنید' : detectionConfidence > 0 ? 'سند تشخیص داده شد؛ دوربین را ثابت نگه دارید' : 'در جست‌وجوی لبه‌های سند…'}</span>
                  </div>
                  {scanMode === 'manual' && <button type="button" onClick={() => updateCorners(DEFAULT_SCAN_CORNERS)} className="text-[10px] font-bold text-blue-300">بازنشانی کادر</button>}
                </div>
                {feedback && <p className="rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-100">{feedback}</p>}
              </div>
            )}
          </div>

          <footer className="sticky bottom-0 z-10 border-t border-white/10 bg-slate-950/95 p-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
            <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
              <button type="button" onClick={onCancel} className="min-h-12 rounded-xl border border-white/15 px-4 text-xs font-bold">انصراف</button>
              {cameraStatus === 'live' && (
                <button type="button" onClick={captureDocument} disabled={processing} className="grid h-16 w-16 shrink-0 place-items-center rounded-full border-[5px] border-white/70 bg-blue-600 text-white shadow-[0_0_0_5px_rgba(37,99,235,.25)] disabled:opacity-50" aria-label="گرفتن عکس سند">
                  {processing ? <RefreshCw className="animate-spin" size={25}/> : <Camera size={26}/>}
                </button>
              )}
              {cameraStatus !== 'live' && <button type="button" onClick={onFallback} className="min-h-12 rounded-xl bg-blue-600 px-4 text-xs font-bold">دوربین سیستم</button>}
              <button type="button" onClick={() => setScanMode('manual')} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-white/15 px-3 text-xs font-bold"><Crop size={16}/> برش دستی</button>
            </div>
          </footer>
        </>
      ) : (
        <>
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-3 p-3">
            <div className="flex items-center justify-between gap-3">
              <div><h3 className="font-black">پیش‌نمایش سند اصلاح‌شده</h3><p className="mt-1 text-[10px] text-slate-400">پرسپکتیو و برش چهارگوشه اعمال شده است.</p></div>
              <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-[10px] font-bold text-emerald-200">آماده PDF</span>
            </div>
            {previewUrl && <div className="grid min-h-[35dvh] flex-1 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-slate-900 p-2"><img src={previewUrl} alt="پیش‌نمایش اسکن سند" className="max-h-[55dvh] max-w-full rounded-lg object-contain shadow-2xl"/></div>}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-black">اصلاح رنگ و خوانایی</h4>
                <Sun size={16} className="text-amber-200"/>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {FILTERS.map((item) => (
                  <button key={item.id} type="button" onClick={() => changeFilter(item.id)} aria-pressed={filter === item.id} className={'rounded-xl border px-3 py-2.5 text-right ' + (filter === item.id ? 'border-blue-400 bg-blue-500/15' : 'border-white/10 bg-white/5')}>
                    <span className="block text-xs font-bold">{item.label}</span>
                    <span className="mt-1 block text-[9px] text-slate-400">{item.caption}</span>
                  </button>
                ))}
              </div>
            </section>
            {feedback && <p className="rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-100">{feedback}</p>}
          </div>
          <footer className="sticky bottom-0 z-10 border-t border-white/10 bg-slate-950/95 p-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
            <div className="mx-auto flex w-full max-w-4xl gap-2">
              <button type="button" onClick={retake} disabled={saving} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/15 px-4 text-xs font-bold disabled:opacity-40"><RefreshCw size={16}/> عکس دوباره</button>
              <button type="button" onClick={() => void saveScan()} disabled={saving} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-black disabled:opacity-40">{saving ? <RefreshCw className="animate-spin" size={16}/> : <Check size={17}/>} افزودن سند به PDF Studio</button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
};
