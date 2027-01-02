import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Production release trigger: PDF Studio app shell and owner toolkit activation.
import {
  ArrowDown, ArrowUp, Camera, Check, ChevronDown, ChevronLeft, FileDown, FileImage, FilePlus2, FileText, Files, Folder, MessageCircle, Loader2, Minus, RotateCw, Save, Scissors, ShieldCheck, Stamp, Trash2, Upload, Sparkles, X,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createAppFileTransfer, consumeAppFileTransferWithContext } from '../lib/appFileTransfer';
import { PDFDocument, degrees } from 'pdf-lib';
import { createPdfOcrWorker, type PdfOcrWorker } from '../lib/pdfOcrWorker';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { PdfDocumentScanner } from '../components/PdfDocumentScanner';
import { downloadTelegramArchivedFile } from '../lib/fileManager';
import { isCloudflareD1AuthHost } from '../lib/recoveryHost';
import {
  createCloudflareFileManagerUploadIdempotencyKey,
  getCloudflareFileManagerArchiveStatus,
  listCloudflareFileManagerFolders,
  uploadCloudflareFileManagerFile,
  type CloudflareFileManagerFolder,
} from '../lib/cloudflareFileManager';
import { PDF_STUDIO_PRESETS, formatPdfTextExport, pageExpressionForMatches, parsePageSelection, suggestDocumentLabel } from '../lib/pdfStudioUtils';
import {
  buildDocumentPageFeatures, buildDocumentPageFeaturesFromText, estimateJpegBytesFromSamples,
  recognizeDocumentPage, anonymizeDocumentPageFeatures, type DocumentPageFeatures, type RecognitionSample, type RecognitionFieldMapping,
} from '../lib/pdfRecognition';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { LARGE_PDF_NO_AUTO_PREVIEW_BYTES, loadPdfDocumentFromFile } from '../lib/pdfFileRangeTransport';

// Keep the PDF.js module worker on the exact origin serving PDF Studio.
// Rewriting mobile.darbandicommercial.ir to another hostname triggers CORS
// and makes PDF.js fall back to a blocked cross-origin fake worker.
GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.compat.js';

type PdfStudioTool = 'home' | 'pages' | 'merge' | 'split' | 'compression' | 'stamp' | 'text' | 'recognition' | 'scanner';
type SourceDocument = { id: string; file: File; pageCount: number; hasProtectedFeatures: boolean; convertedFromImage: boolean };
type ShipmentDraftDocumentMeta = {
  id: string; name: string; displayName: string; documentType: string; tags: string[];
  operationSections: string[]; mimeType: string; sizeBytes: number; pageCount: number;
  storagePath?: string; uploadedBy?: string; extractedFields?: Record<string, string>;
};
type ShipmentReturnBundle = {
  primaryDocumentId: string;
  selectedBillOfLadingId: string;
  documents: Array<{ metadata: ShipmentDraftDocumentMeta; file: File }>;
};
type SplitRow = { id: string; name: string; pageExpression: string };
type FileManagerRow = {
  id: string;
  folder_id: string;
  file_asset_id: string | null;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
};
type RecognitionProviderUsage={document_id:string|null;provider:string;evidence_fields:number;last_used_at:string};
type RecognitionCustomField={id:string;document_type:string;field_key:string;display_label:string};
type DraftRecognitionMapping=RecognitionFieldMapping & {id:string};
const RECOGNITION_DOC_TYPES=[
 {value:'bill_of_lading',label:'بارنامه',fields:['billOfLading','vesselType','packageCount','grossWeight','netWeight','originCountry']},
 {value:'proforma_invoice',label:'پیش‌فاکتور',fields:['invoiceAmount','invoiceCurrency','deliveryTerm','originCountry','cargoDescription','regDate']},
 {value:'commercial_invoice',label:'فاکتور تجاری',fields:['invoiceAmount','invoiceCurrency','deliveryTerm','originCountry','cargoDescription','packageCount','grossWeight','netWeight']},
 {value:'packing_list',label:'لیست عدل‌بندی',fields:['packageCount','cargoDescription','grossWeight','netWeight']},
 {value:'customs_clearance',label:'پروانه/ترخیصیه گمرکی',fields:['regNumber','regDate','tariffCode','dutyRate','packageCount','grossWeight','netWeight']},
 {value:'warehouse_receipt',label:'قبض انبار',fields:['warehouseReceiptNo','warehouseReceiptDate','cargoDescription','packageCount','grossWeight','netWeight']},
 {value:'registration_order_permit',label:'مجوز ثبت سفارش',fields:['regNumber','regDate','bankName','bankBranch','bankBranchCode','lcNumber','invoiceAmount','invoiceCurrency']},
 {value:'certificate_of_origin',label:'گواهی مبدأ',fields:['originCountry','cargoDescription','packageCount','grossWeight','netWeight']},
 {value:'inspection_certificate',label:'گواهی بازرسی',fields:['cargoDescription','packageCount','grossWeight','netWeight','regDate']},
 {value:'insurance_policy',label:'بیمه‌نامه',fields:['insuranceIrr','cargoDescription','grossWeight','netWeight','regDate']},
 {value:'sata',label:'کد/مجوز ساتا',fields:['sataCode','regNumber','regDate','invoiceAmount','invoiceCurrency']},
 {value:'technical_catalog',label:'کاتالوگ فنی',fields:['cargoDescription','tariffCode','grossWeight','netWeight']},
 {value:'power_of_attorney',label:'وکالت‌نامه',fields:['regNumber','regDate','cargoDescription']},
] as const;
const RECOGNITION_FIELD_LABELS:Record<string,string>={
 vesselType:'نوع شناور',regNumber:'شماره ثبت',regDate:'تاریخ ثبت',packageCount:'تعداد بسته',
 warehouseReceiptNo:'شماره قبض انبار',warehouseReceiptDate:'تاریخ قبض انبار',cargoDescription:'شرح کالا',
 originCountry:'کشور مبدأ',transactionCountry:'کشور معامله',deliveryTerm:'شرط تحویل',
 invoiceAmount:'مبلغ فاکتور',invoiceCurrency:'ارز فاکتور',bankBranchCode:'کد شعبه بانک',
 bankName:'نام بانک',bankBranch:'شعبه بانک',lcNumber:'شماره اعتبار اسنادی',
 dutyRate:'نرخ حقوق ورودی',tariffCode:'تعرفه کالا',netWeight:'وزن خالص',grossWeight:'وزن ناخالص',
 billOfLading:'شماره بارنامه',sataCode:'کد ساتا',insuranceIrr:'مبلغ بیمه',
};
type PageItem = {
  id: string;
  documentId: string;
  pageIndex: number;
  thumbnail?: string;
  rotation: number;
  selected: boolean;
  label: string;
  features: DocumentPageFeatures;
  pageArea: number;
  metadataLoaded: boolean;
  metadataSkipped: boolean;
};
type CompressionSettings = {
  mode: 'smart' | 'preserve' | 'raster';
  quality: number;
  dpi: number;
  grayscale: boolean;
};
type CompressionProfile = { id: string; name: string; settings: CompressionSettings };
type CompressionEstimate = {
  low: number; expected: number; high: number;
  preservedPages: number; rasterizedPages: number; sampledPages: number;
};
type ReadyOutput = {
  id: string;
  name: string;
  blob: Blob;
  size: number;
  description: string;
  createdAt: string;
  downloadedAt?: string;
};
type OutputTools = { merge: boolean; split: boolean; compression: boolean; stamp: boolean };
type FileManagerFolder = { id: string; parent_id: string | null; display_name: string; folder_type: string };
type SourcePdfEntry = { file: File; document?: PDFDocument };
const PAGE_PREVIEW_WINDOW_SIZE = 24;
const DEFAULT_PDF_PAGE_AREA = 595 * 842;
const PDF_OCR_PROGRESS_LABELS: Record<string, string> = {
  'loading tesseract core': 'بارگذاری هسته OCR',
  'initializing tesseract': 'راه‌اندازی موتور OCR',
  'loading language traineddata': 'بارگذاری زبان فارسی و انگلیسی',
  'initializing api': 'آماده‌سازی تشخیص متن',
  'recognizing text': 'خواندن متن اسکن',
};
const formatPdfOcrProgress = (phase: string, progress: number) => {
  const label = PDF_OCR_PROGRESS_LABELS[phase] || 'آماده‌سازی OCR';
  return label + (progress > 0 ? ' · ' + Math.round(progress * 100) + '٪' : '…');
};
const EMPTY_PAGE_FEATURES: DocumentPageFeatures = { tokens: [], anchors: [], numericShapes: [], textLength: 0 };
const PROTECTED_PDF_FEATURES_PATTERN = /\/ByteRange\s*\[|\/Type\s*\/Sig\b|\/FT\s*\/Sig\b|\/AcroForm\b|\/XFA\b|\/EmbeddedFiles\b|\/Filespec\b|\/Outlines\b|\/StructTreeRoot\b|\/OutputIntents\b|\/AF\s*\[|\/Annots\b|\/PageLabels\b|\/OCProperties\b|\/OpenAction\b|\/JavaScript\b|\/Perms\b|\/Collection\b|\/Threads\b/i;
const containsProtectedPdfFeatures = async (file: File): Promise<boolean> => {
  const decoder = new TextDecoder('latin1');
  const chunkSize = 1024 * 1024;
  let carry = '';
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    const bytes = await file.slice(offset, Math.min(file.size, offset + chunkSize)).arrayBuffer();
    const chunk = carry + decoder.decode(bytes);
    if (PROTECTED_PDF_FEATURES_PATTERN.test(chunk)) return true;
    carry = chunk.slice(-64);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }
  return false;
};
const formatSize = (bytes: number) => bytes < 1024 * 1024
  ? Math.round(bytes / 1024) + ' KB'
  : (bytes / 1024 / 1024).toFixed(1) + ' MB';
const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
};
const safeName = (name: string) => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 100) || 'document';
const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

export const PdfStudioPage: React.FC = () => {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledTransferIds = useRef(new Set<string>());
  const organizationId = profile?.organization_id || '';
  const inputRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const sampleInputRef = useRef<HTMLInputElement>(null);
  const sourcePdfs = useRef(new Map<string, SourcePdfEntry>());
  const thumbnailUrls = useRef(new Map<string, string>());
  const [documents, setDocuments] = useState<SourceDocument[]>([]);
  const [pages, setPages] = useState<PageItem[]>([]);
  const [pageWindowStart, setPageWindowStart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [selectedText, setSelectedText] = useState('');
  const [splitRows, setSplitRows] = useState<SplitRow[]>([{ id: crypto.randomUUID(), name: 'سند خروجی', pageExpression: '' }]);
  const [packageName, setPackageName] = useState('اسناد خروجی');
  const [outputPreset, setOutputPreset] = useState<'custom' | 'shipPass' | 'guarantee' | 'standard'>('custom');
  const [studioTab, setStudioTab] = useState<'pages' | 'outputs' | 'recognition'>('pages');
  const [activeTool, setActiveTool] = useState<PdfStudioTool>('home');
  const [compressionSettings, setCompressionSettings] = useState<CompressionSettings>({
    mode: 'smart', quality: 0.9, dpi: 240, grayscale: false,
  });
  const [compressionProfiles, setCompressionProfiles] = useState<CompressionProfile[]>([]);
  const [compressionProfileName, setCompressionProfileName] = useState('اسناد خوانا');
  const [compressionEstimate, setCompressionEstimate] = useState<CompressionEstimate | null>(null);
  const [compressionEstimating, setCompressionEstimating] = useState(false);
  const [readyOutputs, setReadyOutputs] = useState<ReadyOutput[]>([]);
  const [shipmentReturnBundle, setShipmentReturnBundle] = useState<ShipmentReturnBundle | null>(null);
  const [outputTools, setOutputTools] = useState<OutputTools>({
    merge: false, split: false, compression: false, stamp: false,
  });
  const [pdfToolkitEnabled, setPdfToolkitEnabled] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [addFileMenuOpen, setAddFileMenuOpen] = useState(false);
  const scannerReturnTool = useRef<PdfStudioTool>('home');
  const [saveFolderOpen, setSaveFolderOpen] = useState(false);
  const [saveFolderLoading, setSaveFolderLoading] = useState(false);
  const [saveFolderSaving, setSaveFolderSaving] = useState(false);
  const [saveFolders, setSaveFolders] = useState<CloudflareFileManagerFolder[]>([]);
  const [saveFolderId, setSaveFolderId] = useState('');
  const [saveOutputIds, setSaveOutputIds] = useState<string[]>([]);
  const [saveFolderProgress, setSaveFolderProgress] = useState('');
  const [compressionStorageReady, setCompressionStorageReady] = useState(false);
  const [recognitionSamples, setRecognitionSamples] = useState<RecognitionSample[]>([]);
  const [recognitionLoading, setRecognitionLoading] = useState(false);
  const [recognitionProviderUsage, setRecognitionProviderUsage] = useState<RecognitionProviderUsage[]>([]);
  const [recognitionCustomFields, setRecognitionCustomFields] = useState<RecognitionCustomField[]>([]);
  const [newRecognitionFieldLabel, setNewRecognitionFieldLabel] = useState('');
  const [customFieldSaving, setCustomFieldSaving] = useState(false);
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [sampleDocumentType, setSampleDocumentType] = useState('warehouse_receipt');
  const [sampleMaskTerms, setSampleMaskTerms] = useState('');
  const [sampleMaskingReviewed, setSampleMaskingReviewed] = useState(false);
  const [sampleFieldMappings, setSampleFieldMappings] = useState<DraftRecognitionMapping[]>([]);
  const [sampleMapField, setSampleMapField] = useState('warehouseReceiptNo');
  const [sampleMapPage, setSampleMapPage] = useState('1');
  const [sampleMapX, setSampleMapX] = useState('10');
  const [sampleMapY, setSampleMapY] = useState('10');
  const [sampleMapWidth, setSampleMapWidth] = useState('30');
  const [sampleMapHeight, setSampleMapHeight] = useState('10');
  const [samplePreviewUrl, setSamplePreviewUrl] = useState('');
  const [samplePreviewLoading, setSamplePreviewLoading] = useState(false);
  const [sampleSelection, setSampleSelection] = useState<{x:number;y:number;width:number;height:number}|null>(null);
  const sampleSelectionStart = useRef<{x:number;y:number}|null>(null);
  const [trainingBusy, setTrainingBusy] = useState(false);
  const [trainingProgress, setTrainingProgress] = useState('');
  const [recognitionProgress, setRecognitionProgress] = useState('');
  const [fileManagerOpen, setFileManagerOpen] = useState(false);
  const [fileManagerLoading, setFileManagerLoading] = useState(false);
  const [fileManagerRows, setFileManagerRows] = useState<FileManagerRow[]>([]);
  const [fileManagerFolders, setFileManagerFolders] = useState<FileManagerFolder[]>([]);
  const [fileManagerCurrentFolderId, setFileManagerCurrentFolderId] = useState<string | null>(null);
  const [fileManagerSearch, setFileManagerSearch] = useState('');
  const [fileManagerSearchAll, setFileManagerSearchAll] = useState(false);
  const [selectedFileManagerIds, setSelectedFileManagerIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    // The owner toolkit is enabled by default; no experimental toggle is shown.
    setPdfToolkitEnabled(String(profile?.role || '') === 'owner');
  }, [profile?.role]);

  useEffect(() => {
    let cancelled = false;
    let timedOut = false;
    let timeoutId = 0;
    let objectUrl = '';
    setSamplePreviewUrl('');
    setSampleSelection(null);
    if (!sampleFile) return;
    setSamplePreviewLoading(true);
    const pageNumber = Math.max(1, Number(sampleMapPage) || 1);
    void (async () => {
      try {
        if (sampleFile.type.startsWith('image/')) {
          objectUrl = URL.createObjectURL(sampleFile);
          if (!cancelled) setSamplePreviewUrl(objectUrl);
          return;
        }

        // Use the range-backed PDF.js loader instead of materializing the full sample
        // in memory. Large PDFs remain previewable on iPhone/iPad.
        const loading = loadPdfDocumentFromFile(sampleFile, { preview: true });
        void loading.then((latePdf) => {
          if (cancelled || timedOut) void latePdf.destroy().catch(() => undefined);
        }).catch(() => undefined);
        const previewTimeout = new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => {
            timedOut = true;
            reject(new Error('آماده‌سازی پیش‌نمایش بیش از ۴۵ ثانیه طول کشید؛ فایل را کوچک‌تر یا دوباره انتخاب کنید.'));
          }, 45_000);
        });
        const pdf = await Promise.race([loading, previewTimeout]);
        try {
          if (pageNumber > pdf.numPages) throw new Error('شماره صفحه از تعداد صفحات نمونه بیشتر است.');
          const page = await pdf.getPage(pageNumber);
          try {
            const base = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: Math.min(1.6, 1200 / Math.max(base.width, base.height)) });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            try {
              const context = canvas.getContext('2d', { alpha: false });
              if (!context) throw new Error('پیش‌نمایش صفحه آماده نشد.');
              context.fillStyle = '#fff';
              context.fillRect(0, 0, canvas.width, canvas.height);
              const renderTask = page.render({ canvasContext: context, viewport });
              try {
                await Promise.race([renderTask.promise, previewTimeout]);
              } catch (renderError) {
                renderTask.cancel();
                throw renderError;
              }
              const url = canvas.toDataURL('image/jpeg', 0.78);
              if (!cancelled) setSamplePreviewUrl(url);
            } finally {
              canvas.width = 1;
              canvas.height = 1;
            }
          } finally {
            page.cleanup();
          }
        } finally {
          await pdf.destroy();
        }
      } catch (previewError) {
        if (!cancelled) setError(previewError instanceof Error ? previewError.message : 'پیش‌نمایش صفحه نمونه ناموفق بود.');
      } finally {
        if (timeoutId) window.clearTimeout(timeoutId);
        if (!cancelled) setSamplePreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sampleFile, sampleMapPage]);

  const selectedPages = useMemo(() => pages.filter((page) => page.selected), [pages]);
  const selectedCount = selectedPages.length;
  const totalBytes = useMemo(() => documents.reduce((sum, item) => sum + item.file.size, 0), [documents]);
  const compressionItems = useMemo(() => selectedCount ? selectedPages : pages, [selectedCount, selectedPages, pages]);
  const visiblePages = useMemo(
    () => pages.slice(pageWindowStart, pageWindowStart + PAGE_PREVIEW_WINDOW_SIZE),
    [pages, pageWindowStart],
  );
  const visiblePageSignature = visiblePages.map((page) => page.id).join('|');

  // Keep page metadata and raster previews lazy. Large source PDFs use byte ranges
  // and do not auto-rasterize or extract text on import, avoiding full-image decode
  // spikes that can terminate an installed mobile browser tab.
  useEffect(() => {
    if (busy || !visiblePages.length) return;
    let cancelled = false;
    const activeIds = new Set(visiblePages.map((page) => page.id));
    for (const [pageId, url] of thumbnailUrls.current) {
      if (!activeIds.has(pageId)) {
        URL.revokeObjectURL(url);
        thumbnailUrls.current.delete(pageId);
      }
    }
    setPages((previous) => previous.map((page) =>
      activeIds.has(page.id) || !page.thumbnail ? page : { ...page, thumbnail: undefined }
    ));

    const groups = new Map<string, PageItem[]>();
    for (const page of visiblePages) {
      const entry = sourcePdfs.current.get(page.documentId);
      if (!entry) continue;
      const largePdf = entry.file.size >= LARGE_PDF_NO_AUTO_PREVIEW_BYTES;
      if (page.metadataLoaded && (largePdf || page.thumbnail)) continue;
      const group = groups.get(page.documentId) || [];
      group.push(page);
      groups.set(page.documentId, group);
    }
    if (!groups.size) return;

    void (async () => {
      const generated: Array<{ pageId: string; url: string }> = [];
      const metadataUpdates = new Map<string, {
        features: DocumentPageFeatures;
        pageArea: number;
        label: string;
        metadataLoaded: boolean;
        metadataSkipped: boolean;
      }>();
      try {
        for (const [documentId, documentPages] of groups) {
          if (cancelled) break;
          const entry = sourcePdfs.current.get(documentId);
          if (!entry) continue;
          const largePdf = entry.file.size >= LARGE_PDF_NO_AUTO_PREVIEW_BYTES;
          let previewDocument: any = null;
          try {
            previewDocument = await loadPdfDocumentFromFile(entry.file, { preview: true });
            for (const pageItem of documentPages) {
              if (cancelled) break;
              const page = await previewDocument.getPage(pageItem.pageIndex + 1);
              try {
                const unitViewport = page.getViewport({ scale: 1 });
                let features = pageItem.features;
                let label = pageItem.label;

                if (!pageItem.metadataLoaded && !largePdf) {
                  try {
                    const textContent = await page.getTextContent();
                    const boundedItems = (textContent.items as any[])
                      .slice(0, 1200)
                      .map((item: any) => ({
                        ...item,
                        str: typeof item.str === 'string' ? item.str.slice(0, 256) : '',
                      }));
                    const pageText = boundedItems
                      .map((item: any) => item.str)
                      .join(' ')
                      .slice(0, 5000);
                    features = buildDocumentPageFeatures(
                      boundedItems,
                      unitViewport.width,
                      unitViewport.height,
                    );
                    const recognized = features.tokens.length
                      ? recognizeDocumentPage(features, recognitionSamples)
                      : null;
                    label = recognized && recognized.confidence >= 0.2
                      ? recognized.documentType
                      : suggestDocumentLabel(pageText, entry.file.name, pageItem.pageIndex + 1);
                  } catch {
                    // Text extraction is an optional convenience, never a prerequisite
                    // for opening, selecting, reordering or exporting source pages.
                  }
                }

                if (!largePdf && !pageItem.thumbnail) {
                  try {
                    const scale = Math.min(0.24, 240 / Math.max(unitViewport.width, unitViewport.height));
                    const viewport = page.getViewport({ scale });
                    const canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.ceil(viewport.width));
                    canvas.height = Math.max(1, Math.ceil(viewport.height));
                    const context = canvas.getContext('2d', { alpha: false });
                    if (context) {
                      context.fillStyle = '#fff';
                      context.fillRect(0, 0, canvas.width, canvas.height);
                      await page.render({ canvasContext: context, viewport }).promise;
                      const blob = await new Promise<Blob | null>((resolve) =>
                        canvas.toBlob(resolve, 'image/jpeg', 0.55)
                      );
                      if (blob) generated.push({ pageId: pageItem.id, url: URL.createObjectURL(blob) });
                    }
                    canvas.width = 1;
                    canvas.height = 1;
                  } catch {
                    // Oversized/unsupported page images are intentionally left without
                    // a thumbnail; the original page remains available to PDF actions.
                  }
                }

                metadataUpdates.set(pageItem.id, {
                  features,
                  pageArea: unitViewport.width * unitViewport.height,
                  label,
                  metadataLoaded: true,
                  metadataSkipped: largePdf,
                });
              } finally {
                page.cleanup();
              }
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            }
          } finally {
            if (previewDocument) await previewDocument.destroy().catch(() => undefined);
          }
        }

        if (cancelled) {
          generated.forEach((item) => URL.revokeObjectURL(item.url));
          return;
        }
        generated.forEach((item) => thumbnailUrls.current.set(item.pageId, item.url));
        const generatedById = new Map(generated.map((item) => [item.pageId, item.url]));
        if (metadataUpdates.size || generated.length) {
          setPages((previous) => previous.map((page) => {
            const metadata = metadataUpdates.get(page.id);
            const thumbnail = generatedById.get(page.id);
            return metadata || thumbnail
              ? { ...page, ...(metadata || {}), ...(thumbnail ? { thumbnail } : {}) }
              : page;
          }));
        }
      } catch {
        generated.forEach((item) => URL.revokeObjectURL(item.url));
        // Preview failures must never take down page import or the whole app.
      }
    })();

    return () => { cancelled = true; };
  // The page-ID signature intentionally ignores metadata/thumbnail updates.
  }, [visiblePageSignature, pageWindowStart, busy, recognitionSamples]);
  useEffect(() => {
    if (!pages.length) {
      if (pageWindowStart !== 0) setPageWindowStart(0);
      return;
    }
    const lastWindowStart = Math.floor((pages.length - 1) / PAGE_PREVIEW_WINDOW_SIZE) * PAGE_PREVIEW_WINDOW_SIZE;
    if (pageWindowStart > lastWindowStart) setPageWindowStart(lastWindowStart);
  }, [pages.length, pageWindowStart]);

  const queueOutputs = (outputs: Array<{ blob: Blob; name: string; description: string }>) => {
    if (!outputs.length) return;
    const prepared: ReadyOutput[] = outputs.map((output) => ({
      id: crypto.randomUUID(),
      name: output.name,
      blob: output.blob,
      size: output.blob.size,
      description: output.description,
      createdAt: new Date().toISOString(),
    }));
    setReadyOutputs((previous) => [...prepared, ...previous]);
    setStatus(
      prepared.length === 1
        ? 'فایل «' + prepared[0].name + '» آماده است. برای دریافت، دکمه دانلود را بزنید؛ فایل‌های ورودی و تنظیمات حفظ می‌شوند.'
        : prepared.length + ' فایل آماده دانلود است. دکمه دانلود هر فایل را جداگانه بزنید؛ محیط کاری حفظ می‌شود.'
    );
  };

  const downloadReadyOutput = (output: ReadyOutput) => {
    downloadBlob(output.blob, output.name);
    setReadyOutputs((previous) => previous.map((item) =>
      item.id === output.id ? { ...item, downloadedAt: new Date().toISOString() } : item
    ));
    setStatus('دانلود «' + output.name + '» آغاز شد. فایل‌های فراخوانی‌شده، ترتیب صفحات و تنظیمات در PDF Studio باقی ماندند.');
  };

  const transferReadyOutput = async (output: ReadyOutput, target: 'chat' | 'file-manager') => {
    try {
      const outputType = output.blob.type || (output.name.toLowerCase().endsWith('.txt') ? 'text/plain;charset=utf-8' : 'application/pdf');
      const file = new File([output.blob], output.name, { type: outputType, lastModified: Date.now() });
      const transferId = await createAppFileTransfer([file], target);
      navigate(target === 'chat'
        ? '/chat?fileTransfer=' + encodeURIComponent(transferId)
        : '/file-manager?fileTransfer=' + encodeURIComponent(transferId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'انتقال خروجی ناموفق بود.');
    }
  };
  const saveFolderOptions = useMemo(() => {
    const eligible = saveFolders.filter((folder) => Boolean(folder.shipment_id) ||
      (Boolean(folder.client_id) && ['client', 'custom'].includes(folder.folder_type)));
    const byId = new Map(saveFolders.map((folder) => [folder.id, folder]));
    return eligible.map((folder) => {
      const segments = [folder.display_name];
      let parentId = folder.parent_id;
      let hops = 0;
      while (parentId && hops < 30) {
        const parent = byId.get(parentId);
        if (!parent) break;
        segments.unshift(parent.display_name);
        parentId = parent.parent_id;
        hops += 1;
      }
      return { id: folder.id, label: folder.relative_path || segments.join(' / ') };
    }).sort((left, right) => left.label.localeCompare(right.label, 'fa'));
  }, [saveFolders]);

  const currentFileManagerFolder = useMemo(
    () => fileManagerFolders.find((folder) => folder.id === fileManagerCurrentFolderId) || null,
    [fileManagerFolders, fileManagerCurrentFolderId],
  );
  const fileManagerFolderPath = useMemo(() => {
    const path: FileManagerFolder[] = [];
    let current = currentFileManagerFolder;
    let hops = 0;
    while (current && hops < 30) {
      path.unshift(current);
      current = current.parent_id ? fileManagerFolders.find((folder) => folder.id === current!.parent_id) || null : null;
      hops += 1;
    }
    return path;
  }, [currentFileManagerFolder, fileManagerFolders]);
  const visibleFileManagerFolders = useMemo(
    () => fileManagerFolders.filter((folder) => folder.parent_id === fileManagerCurrentFolderId),
    [fileManagerFolders, fileManagerCurrentFolderId],
  );
  const visibleFileManagerRows = useMemo(() => {
    const query = fileManagerSearch.trim().toLocaleLowerCase();
    return fileManagerRows.filter((row) => {
      const folder = fileManagerFolders.find((item) => item.id === row.folder_id);
      const folderPath = folder ? folder.display_name.toLocaleLowerCase() : '';
      const inScope = fileManagerSearchAll || row.folder_id === fileManagerCurrentFolderId;
      const matches = !query || row.original_name.toLocaleLowerCase().includes(query) || folderPath.includes(query);
      return inScope && matches;
    });
  }, [fileManagerRows, fileManagerFolders, fileManagerCurrentFolderId, fileManagerSearch, fileManagerSearchAll]);

  useEffect(() => {
    if (!organizationId) return;
    try {
      const stored = localStorage.getItem('customs-os-pdfstudio-compression:' + organizationId);
      if (stored) {
        const parsed = JSON.parse(stored) as { settings?: CompressionSettings; profiles?: CompressionProfile[] };
        if (parsed.settings) setCompressionSettings(parsed.settings);
        if (Array.isArray(parsed.profiles)) setCompressionProfiles(parsed.profiles);
      }
    } catch {
      // Local settings are an enhancement; blocked storage must not stop PDF Studio.
    } finally {
      setCompressionStorageReady(true);
    }
  }, [organizationId]);

  useEffect(() => {
    if (!organizationId || !compressionStorageReady) return;
    try {
      localStorage.setItem('customs-os-pdfstudio-compression:' + organizationId, JSON.stringify({
        settings: compressionSettings,
        profiles: compressionProfiles,
      }));
    } catch {
      // Settings remain active in the current session when browser storage is full or blocked.
    }
  }, [organizationId, compressionStorageReady, compressionSettings, compressionProfiles]);

  const loadRecognitionSamples = useCallback(async () => {
    if (!organizationId) return;
    if (!['owner', 'admin', 'broker', 'accountant', 'warehouse'].includes(String(profile?.role || ''))) {
      setRecognitionSamples([]);
      setRecognitionProviderUsage([]);
      return;
    }
    setRecognitionLoading(true);
    try {
      const requestController = new AbortController();
      const requestTimeout = window.setTimeout(() => requestController.abort(), 30_000);
      let response: Response;
      try {
        response = await fetch('/api/pdf-recognition/samples', {
          credentials: 'same-origin', cache: 'no-store', signal: requestController.signal,
        });
      } catch (requestError) {
        if (requestController.signal.aborted) throw new Error('دریافت الگوهای تشخیص بیش از ۳۰ ثانیه طول کشید؛ اتصال را بررسی کنید.');
        throw requestError;
      } finally {
        window.clearTimeout(requestTimeout);
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'دریافت الگوهای تشخیص ناموفق بود.');
      setRecognitionSamples((payload.samples || []) as RecognitionSample[]);
      setRecognitionProviderUsage((payload.providerUsage || []) as RecognitionProviderUsage[]);
      setRecognitionCustomFields((payload.customFields || []) as RecognitionCustomField[]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دریافت الگوهای تشخیص ناموفق بود.');
    } finally {
      setRecognitionLoading(false);
    }
  }, [organizationId, profile?.role]);

  useEffect(() => { void loadRecognitionSamples(); }, [loadRecognitionSamples]);

  const getSourcePdf = async (documentId: string): Promise<PDFDocument> => {
    const entry = sourcePdfs.current.get(documentId);
    if (!entry) throw new Error('فایل اصلی یکی از صفحات در حافظه پیدا نشد؛ فایل PDF را دوباره اضافه کنید.');
    if (!entry.document) {
      // Parse the original only when an edit/export operation actually needs pdf-lib.
      entry.document = await PDFDocument.load(await entry.file.arrayBuffer());
    }
    return entry.document;
  };

  const loadFiles = useCallback(async (files: File[]) => {
    const acceptedFiles = files.filter((file) => {
      const type = (file.type || '').toLowerCase();
      return type === 'application/pdf' || /\.pdf$/i.test(file.name) || type === 'image/png' || type === 'image/jpeg' || /\.(png|jpe?g)$/i.test(file.name);
    });
    if (!acceptedFiles.length) {
      setError('فقط PDF و تصویرهای JPG یا PNG پشتیبانی می‌شوند.');
      return;
    }
    setBusy(true);
    setError('');
    setPageWindowStart(0);
    setStatus('در حال خواندن ساختار فایل‌ها؛ پیش‌نمایش صفحات به‌صورت مرحله‌ای ساخته می‌شود…');
    try {
      for (const file of acceptedFiles) {
        if (file.size <= 0) throw new Error('فایل خالی است: ' + file.name);
        const type = (file.type || '').toLowerCase();
        const isImage = type === 'image/png' || type === 'image/jpeg' || /\.(png|jpe?g)$/i.test(file.name);
        let sourceFile = file;
        let hasProtectedFeatures = false;

        if (isImage) {
          const fileBytes = await file.arrayBuffer();
          const pdfSource = await PDFDocument.create();
          const image = type === 'image/png' || /\.png$/i.test(file.name)
            ? await pdfSource.embedPng(fileBytes)
            : await pdfSource.embedJpg(fileBytes);
          const naturalWidth = image.width * 0.75;
          const naturalHeight = image.height * 0.75;
          const imageScale = Math.min(1, 1440 / Math.max(naturalWidth, naturalHeight));
          const width = Math.max(1, naturalWidth * imageScale);
          const height = Math.max(1, naturalHeight * imageScale);
          const page = pdfSource.addPage([width, height]);
          page.drawImage(image, { x: 0, y: 0, width, height });
          const generatedPdfBytes = await pdfSource.save();
          sourceFile = new File([toArrayBuffer(generatedPdfBytes)], safeName(file.name) + '.pdf', {
            type: 'application/pdf',
            lastModified: Date.now(),
          });
        } else {
          hasProtectedFeatures = await containsProtectedPdfFeatures(file);
        }

        let previewDocument: any = null;
        try {
          // File-backed ranges prevent a blob: URL from materializing the complete PDF
          // as one response buffer. Import only the page count here; text metadata and
          // thumbnails are deferred to the current page window after the import finishes.
          previewDocument = await loadPdfDocumentFromFile(sourceFile);
          const id = 'pdf-' + crypto.randomUUID();
          const nextPages: PageItem[] = [];
          for (let pageNumber = 1; pageNumber <= previewDocument.numPages; pageNumber += 1) {
            nextPages.push({
              id: id + '-page-' + pageNumber,
              documentId: id,
              pageIndex: pageNumber - 1,
              rotation: 0,
              selected: false,
              label: suggestDocumentLabel('', file.name, pageNumber),
              features: EMPTY_PAGE_FEATURES,
              pageArea: DEFAULT_PDF_PAGE_AREA,
              metadataLoaded: false,
              metadataSkipped: false,
            });
            if (pageNumber % 128 === 0) {
              setStatus('در حال آماده‌سازی فهرست صفحات ' + pageNumber + ' از ' + previewDocument.numPages + ' · ' + file.name);
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            }
          }
          sourcePdfs.current.set(id, { file: sourceFile });
          setDocuments((previous) => [...previous, { id, file, pageCount: previewDocument.numPages, hasProtectedFeatures, convertedFromImage: isImage }]);
          setPages((previous) => [...previous, ...nextPages]);
        } finally {
          if (previewDocument) await previewDocument.destroy().catch(() => undefined);
        }
      }
      setStatus(acceptedFiles.length + ' فایل PDF یا تصویر به محیط کار اضافه شد؛ پیشنهاد نام فقط از متن قابل انتخاب PDF استفاده می‌کند و OCR انجام نمی‌شود.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'خواندن فایل ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }, [recognitionSamples]);


  const incomingTransferId = searchParams.get('fileTransfer');
  useEffect(() => {
    if (!incomingTransferId || handledTransferIds.current.has(incomingTransferId)) return;
    handledTransferIds.current.add(incomingTransferId);
    void consumeAppFileTransferWithContext(incomingTransferId, 'pdf-studio')
      .then(async ({ files, context }) => {
        const draftMetadata = Array.isArray(context?.shipmentDraftDocuments)
          ? context.shipmentDraftDocuments as ShipmentDraftDocumentMeta[]
          : [];
        if (context?.returnTo === 'shipment' && draftMetadata.length === files.length && files.length > 0) {
          const primaryDocumentId = String(context.primaryDocumentId || '');
          const primaryIndex = draftMetadata.findIndex((item) => item.id === primaryDocumentId);
          if (primaryIndex < 0) throw new Error('سند اصلی برای بازگشت به ثبت محموله پیدا نشد.');
          setShipmentReturnBundle({
            primaryDocumentId,
            selectedBillOfLadingId: String(context.selectedBillOfLadingId || ''),
            documents: draftMetadata.map((metadata, index) => ({ metadata, file: files[index] })),
          });
          await loadFiles([files[primaryIndex]]);
          setStatus('سند انتخاب‌شده از ثبت محموله باز شد؛ سایر فایل‌های موقت نیز برای بازگشت حفظ شده‌اند.');
        } else {
          await loadFiles(files);
          setStatus(files.length + ' فایل انتقال‌یافته از بخش دیگر به PDF Studio اضافه شد.');
        }
        setActiveTool('pages');
        setStudioTab('pages');
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'دریافت فایل انتقالی ناموفق بود.'))
      .finally(() => {
        const next = new URLSearchParams(searchParams);
        next.delete('fileTransfer');
        setSearchParams(next, { replace: true });
      });
  }, [incomingTransferId, loadFiles, searchParams, setSearchParams]);

  useEffect(() => () => {
    sourcePdfs.current.clear();
    for (const url of thumbnailUrls.current.values()) URL.revokeObjectURL(url);
    thumbnailUrls.current.clear();
  }, []);

  const updatePage = (id: string, patch: Partial<PageItem>) => {
    setPages((previous) => previous.map((page) => page.id === id ? { ...page, ...patch } : page));
  };
  const toggleSelection = (id: string) => {
    setPages((previous) => previous.map((page) => page.id === id ? { ...page, selected: !page.selected } : page));
  };
  const selectAll = () => setPages((previous) => previous.map((page) => ({ ...page, selected: true })));
  const clearSelection = () => setPages((previous) => previous.map((page) => ({ ...page, selected: false })));

  const removeSelected = () => {
    if (!selectedCount) return setError('ابتدا یک یا چند صفحه را انتخاب کنید.');
    setPages((previous) => previous.filter((page) => !page.selected));
    setStatus(selectedCount + ' صفحه از خروجی حذف شد؛ فایل اصلی تغییر نکرده است.');
  };
  const rotateSelected = () => {
    if (!selectedCount) return setError('صفحه‌هایی را که می‌خواهید بچرخانید انتخاب کنید.');
    setPages((previous) => previous.map((page) =>
      page.selected ? { ...page, rotation: (page.rotation + 90) % 360 } : page
    ));
    setStatus(selectedCount + ' صفحه ۹۰ درجه چرخانده شد.');
  };
  const movePage = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= pages.length) return;
    setPages((previous) => {
      const next = [...previous];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };
  const onDropPage = (event: React.DragEvent, targetIndex: number) => {
    event.preventDefault();
    const sourceIndex = Number(event.dataTransfer.getData('text/page-index'));
    if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= pages.length || sourceIndex === targetIndex) return;
    setPages((previous) => {
      const next = [...previous];
      const [item] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, item);
      return next;
    });
  };

  const createPdfBytes = async (items: PageItem[]) => {
    if (!items.length) throw new Error('برای خروجی هیچ صفحه‌ای باقی نمانده است.');
    const output = await PDFDocument.create();
    for (const item of items) {
      const source = await getSourcePdf(item.documentId);
      const [copied] = await output.copyPages(source, [item.pageIndex]);
      if (item.rotation) copied.setRotation(degrees((copied.getRotation().angle + item.rotation) % 360));
      output.addPage(copied);
    }
    return output.save({ useObjectStreams: true });
  };

  const returnEditedPdfToShipment = async () => {
    const bundle = shipmentReturnBundle;
    if (!bundle) return setError('این PDF از ثبت محموله فراخوانی نشده است.');
    if (!pages.length) return setError('برای بازگشت به محموله، حداقل یک صفحه باید باقی بماند.');
    const protectedIncluded = pages.some((item) => documents.some((document) =>
      document.id === item.documentId && document.hasProtectedFeatures));
    if (protectedIncluded && !window.confirm('فایل ورودی دارای امضا یا ساختار محافظت‌شده است. بازسازی صفحات ممکن است امضای دیجیتال/فرم تعاملی را معتبر نگه ندارد؛ فایل اصلی در آرشیو دست‌نخورده می‌ماند. فقط نسخه ویرایش‌شده را به محموله برگردانیم؟')) return;

    setBusy(true);
    setError('');
    try {
      const bytes = await createPdfBytes(pages);
      const primary = bundle.documents.find((item) => item.metadata.id === bundle.primaryDocumentId);
      if (!primary) throw new Error('اطلاعات سند اصلی برای بازگشت پیدا نشد.');
      const editedFile = new File([toArrayBuffer(bytes)], primary.metadata.name || primary.file.name || 'document.pdf', {
        type: 'application/pdf', lastModified: Date.now(),
      });
      const returnFiles = bundle.documents.map((item) =>
        item.metadata.id === bundle.primaryDocumentId ? editedFile : item.file
      );
      const transferId = await createAppFileTransfer(returnFiles, 'shipment', {
        editedDocumentId: bundle.primaryDocumentId,
        selectedBillOfLadingId: bundle.selectedBillOfLadingId,
        shipmentDraftDocuments: bundle.documents.map((item) => item.metadata),
      });
      navigate('/operations?shipmentFileTransfer=' + encodeURIComponent(transferId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'بازگرداندن PDF ویرایش‌شده به محموله ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const buildPdf = async (items: PageItem[], fileName: string, description: string) => {
    const bytes = await createPdfBytes(items);
    const outputName = fileName.endsWith('.pdf') ? fileName : fileName + '.pdf';
    queueOutputs([{ blob: new Blob([toArrayBuffer(bytes)], { type: 'application/pdf' }), name: outputName, description }]);
  };

  const renderPdfPageJpeg = async (pdfPage: any, item: PageItem, settings: CompressionSettings) => {
    const scale = settings.dpi / 72;
    const rotation = (pdfPage.rotate + item.rotation) % 360;
    const viewport = pdfPage.getViewport({ scale, rotation });
    const baseViewport = pdfPage.getViewport({ scale: 1, rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('امکان بازسازی صفحه وجود ندارد.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.filter = settings.grayscale ? 'grayscale(1)' : 'none';
    await pdfPage.render({ canvasContext: context, viewport }).promise;
    context.filter = 'none';
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('ساخت تصویر فشرده صفحه ناموفق بود.')), 'image/jpeg', settings.quality)
    );
    const area = viewport.width * viewport.height;
    canvas.width = 1;
    canvas.height = 1;
    return { blob, width: baseViewport.width, height: baseViewport.height, area };
  };

  const shouldPreservePageText = (page: PageItem) =>
    page.metadataSkipped || !page.metadataLoaded || page.features.textLength >= 18 || page.features.tokens.length >= 5;

  const compressDocumentPages = async (
    items: PageItem[],
    settings: CompressionSettings,
    preserveDocumentIds: Set<string> = new Set(),
  ): Promise<{ blob: Blob; preservedPages: number; rasterizedPages: number }> => {
    if (!items.length) throw new Error('صفحه‌ای برای فشرده‌سازی انتخاب نشده است.');
    const output = await PDFDocument.create();
    const previewDocuments = new Map<string, any>();
    let preservedPages = 0;
    let rasterizedPages = 0;
    try {
      for (const item of items) {
        const entry = sourcePdfs.current.get(item.documentId);
        if (!entry) throw new Error('منبع یکی از صفحات در حافظه پیدا نشد.');
        const keepText = preserveDocumentIds.has(item.documentId) || settings.mode === 'preserve' || (settings.mode === 'smart' && shouldPreservePageText(item));
        if (keepText) {
          const source = await getSourcePdf(item.documentId);
          const [copied] = await output.copyPages(source, [item.pageIndex]);
          if (item.rotation) copied.setRotation(degrees((copied.getRotation().angle + item.rotation) % 360));
          output.addPage(copied);
          preservedPages += 1;
          continue;
        }

        let preview = previewDocuments.get(item.documentId);
        if (!preview) {
          preview = await loadPdfDocumentFromFile(entry.file);
          previewDocuments.set(item.documentId, preview);
        }
        const sourcePage = await preview.getPage(item.pageIndex + 1);
        const rendered = await renderPdfPageJpeg(sourcePage, item, settings);
        const embedded = await output.embedJpg(await rendered.blob.arrayBuffer());
        const targetPage = output.addPage([rendered.width, rendered.height]);
        targetPage.drawImage(embedded, { x: 0, y: 0, width: rendered.width, height: rendered.height });
        rasterizedPages += 1;
        sourcePage.cleanup();
      }
      const bytes = await output.save({ useObjectStreams: true });
      return {
        blob: new Blob([toArrayBuffer(bytes)], { type: 'application/pdf' }),
        preservedPages,
        rasterizedPages,
      };
    } finally {
      await Promise.all([...previewDocuments.values()].map((preview) => preview.destroy().catch(() => undefined)));
    }
  };


  const compressPagesToTarget = async (items: PageItem[], targetBytes: number) => {
    const attempts = [
      { dpi: 240, quality: 0.9 },
      { dpi: 210, quality: 0.86 },
      { dpi: 180, quality: 0.82 },
      { dpi: 150, quality: 0.78 },
      { dpi: 120, quality: 0.72 },
    ];
    let smallest: Blob | null = null;
    let used = attempts[attempts.length - 1];
    for (const attempt of attempts) {
      setStatus('فشرده‌سازی برای سقف ۲ مگابایت: ' + attempt.dpi + ' DPI و کیفیت ' + Math.round(attempt.quality * 100) + '٪…');
      const result = await compressDocumentPages(items, {
        mode: 'raster',
        dpi: attempt.dpi,
        quality: attempt.quality,
        grayscale: compressionSettings.grayscale,
      });
      if (!smallest || result.blob.size < smallest.size) {
        smallest = result.blob;
        used = attempt;
      }
      if (result.blob.size <= targetBytes) return { blob: result.blob, scale: attempt.dpi / 72, quality: attempt.quality };
    }
    if (smallest && smallest.size <= targetBytes) return { blob: smallest, scale: used.dpi / 72, quality: used.quality };
    throw new Error('با کمترین تنظیمات قابل‌قبول هم خروجی زیر ۲ مگابایت نشد. کمترین حجم به‌دست‌آمده: ' + formatSize(smallest?.size || 0) + '؛ برای حفظ خوانایی اعداد، اسناد را به چند خروجی تقسیم کنید.');
  };

  const estimateCompression = async () => {
    if (!compressionItems.length) return setError('ابتدا فایل‌ها یا صفحه‌های موردنظر را انتخاب کنید.');
    setCompressionEstimating(true);
    setCompressionEstimate(null);
    setError('');
    try {
      const settings = { ...compressionSettings };
      const protectedIds = new Set(documents.filter((document) => document.hasProtectedFeatures).map((document) => document.id));
      const preserved = compressionItems.filter((item) =>
        protectedIds.has(item.documentId) || settings.mode === 'preserve' || (settings.mode === 'smart' && shouldPreservePageText(item))
      );
      const rasterPages = compressionItems.filter((item) => !preserved.includes(item));
      const pageAreas = rasterPages.map((item) => item.pageArea * (settings.dpi / 72) ** 2);
      const samples: Array<{ bytes: number; area: number }> = [];
      const grouped = new Map<string, PageItem[]>();
      for (const item of rasterPages) grouped.set(item.documentId, [...(grouped.get(item.documentId) || []), item]);
      const previewDocuments = new Map<string, any>();
      let preservedBytes = 0;
      for (const document of documents) {
        const items = compressionItems.filter((item) => item.documentId === document.id);
        if (!items.length) continue;
        const kept = items.filter((item) => preserved.includes(item));
        if (document.hasProtectedFeatures) {
          preservedBytes += document.file.size * (items.length / Math.max(1, document.pageCount));
        } else if (kept.length) {
          preservedBytes += document.file.size * (kept.length / Math.max(1, document.pageCount));
        }
      }
      try {
        for (const [documentId, items] of grouped) {
          const source = sourcePdfs.current.get(documentId);
          if (!source) continue;
          const preview = await loadPdfDocumentFromFile(source.file);
          previewDocuments.set(documentId, preview);
          const sampleIndices = [...new Set([0, Math.floor((items.length - 1) / 2), items.length - 1])];
          for (const index of sampleIndices) {
            const item = items[index];
            const page = await preview.getPage(item.pageIndex + 1);
            const rendered = await renderPdfPageJpeg(page, item, settings);
            samples.push({ bytes: rendered.blob.size, area: rendered.area });
          }
        }
      } finally {
        await Promise.all([...previewDocuments.values()].map((preview) => preview.destroy().catch(() => undefined)));
      }
      const imageEstimate = estimateJpegBytesFromSamples(samples, pageAreas, rasterPages.length * 18_000);
      const overhead = compressionItems.length * 14_000;
      const expected = Math.round(imageEstimate.expected + preservedBytes + overhead);
      const low = Math.round(imageEstimate.low + preservedBytes + overhead * 0.75);
      const high = Math.round(imageEstimate.high + preservedBytes + overhead * 1.35);
      setCompressionEstimate({
        low: Math.max(0, low),
        expected: Math.max(0, expected),
        high: Math.max(0, high),
        preservedPages: preserved.length,
        rasterizedPages: rasterPages.length,
        sampledPages: samples.length,
      });
      setStatus('برآورد حجم با نمونه‌گیری از ' + samples.length + ' صفحه انجام شد؛ این عدد تخمینی است و حجم نهایی پس از ساخت PDF دقیق مشخص می‌شود.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'برآورد حجم خروجی ناموفق بود.');
    } finally {
      setCompressionEstimating(false);
    }
  };

  const compressActivePdf = async () => {
    if (!documents.length || !compressionItems.length) return setError('ابتدا فایل یا صفحه برای فشرده‌سازی انتخاب کنید.');

    const protectedDocumentIds = new Set(
      documents.filter((document) => document.hasProtectedFeatures && compressionItems.some((item) => item.documentId === document.id))
        .map((document) => document.id),
    );
    // Explicit raster mode means the user has accepted losing page-level PDF features.
    // Smart/preserve modes keep complex source documents vector-based where possible.
    const pagePreservationIds = compressionSettings.mode === 'raster' ? new Set<string>() : protectedDocumentIds;
    const warnings: string[] = [];
    if (compressionSettings.mode === 'raster') {
      warnings.push('در حالت فشرده‌سازی تصویری کامل، متن قابل جست‌وجو، فرم‌ها، لینک‌ها و لایه‌ها حفظ نمی‌شوند.');
    }
    if (protectedDocumentIds.size) {
      warnings.push(compressionSettings.mode === 'raster'
        ? 'این PDF ساختار محافظت‌شده‌ای مانند امضا، فرم، پیوند یا لایه دارد. در حالت تصویری این ویژگی‌ها به خروجی منتقل نمی‌شوند و اعتبار امضای دیجیتال حفظ نخواهد شد.'
        : 'این PDF ساختار محافظت‌شده‌ای مانند امضا، فرم، پیوند یا لایه دارد. ساخت PDF جدید ممکن است اعتبار امضای دیجیتال یا اجزای تعاملی را حفظ نکند؛ در حالت هوشمند این صفحات تا حد امکان برداری باقی می‌مانند.');
    }
    if (warnings.length && !window.confirm(warnings.join('\n\n') + '\n\nفایل‌های اصلی بدون تغییر باقی می‌مانند. ادامه می‌دهید؟')) return;

    setBusy(true);
    setError('');
    try {
      // Estimate selected source size by page ratio instead of constructing a full duplicate PDF.
      const selectedPageCounts = new Map<string, number>();
      for (const item of compressionItems) {
        selectedPageCounts.set(item.documentId, (selectedPageCounts.get(item.documentId) || 0) + 1);
      }
      const originalBytes = documents.reduce((total, document) => {
        const selectedCount = selectedPageCounts.get(document.id) || 0;
        if (!selectedCount) return total;
        return total + (selectedCount >= document.pageCount
          ? document.file.size
          : Math.ceil(document.file.size * selectedCount / Math.max(1, document.pageCount)));
      }, 0);
      let candidate = await compressDocumentPages(compressionItems, compressionSettings, pagePreservationIds);
      let compressionMode = compressionSettings.mode;

      if (candidate.blob.size >= originalBytes && compressionSettings.mode === 'smart') {
        const confirmed = window.confirm(
          'حالت هوشمند حجم این PDF را کاهش نداد؛ احتمالاً صفحات اسکن‌شده دارای لایه متن هستند. برای کاهش بیشتر می‌توان صفحات غیرمحافظت‌شده را به تصویر تبدیل کرد، اما متن آن صفحات دیگر قابل جست‌وجو یا انتخاب نخواهد بود. فایل اصلی دست‌نخورده می‌ماند. ادامه می‌دهید؟',
        );
        if (!confirmed) {
          setStatus('فشرده‌سازی هوشمند کاهش حجمی ایجاد نکرد؛ فایل اصلی و صفحات کاری بدون تغییر باقی ماندند.');
          return;
        }
        compressionMode = 'raster';
      }

      if (compressionMode === 'raster' && candidate.blob.size >= originalBytes) {
        const rasterAttempts = [
          { dpi: compressionSettings.dpi, quality: compressionSettings.quality },
          { dpi: Math.min(compressionSettings.dpi, 180), quality: Math.min(compressionSettings.quality, 0.82) },
          { dpi: Math.min(compressionSettings.dpi, 150), quality: Math.min(compressionSettings.quality, 0.76) },
          { dpi: Math.min(compressionSettings.dpi, 120), quality: Math.min(compressionSettings.quality, 0.70) },
        ].filter((attempt, index, all) =>
          all.findIndex((item) => item.dpi === attempt.dpi && item.quality === attempt.quality) === index,
        );

        for (let index = 0; index < rasterAttempts.length; index += 1) {
          const attempt = rasterAttempts[index];
          if (compressionSettings.mode === 'raster' && index === 0) continue;
          setStatus('حجم هنوز کاهش نیافته؛ تلاش ' + (index + 1) + ' از ' + rasterAttempts.length +
            ' با ' + attempt.dpi + ' DPI و کیفیت ' + Math.round(attempt.quality * 100) + '٪…');
          const next = await compressDocumentPages(compressionItems, {
            ...compressionSettings,
            mode: 'raster',
            ...attempt,
          }, pagePreservationIds);
          if (next.blob.size < candidate.blob.size) candidate = next;
          if (candidate.blob.size < originalBytes) break;
        }
      }

      if (candidate.blob.size >= originalBytes) {
        const actualSize = formatSize(candidate.blob.size);
        if (compressionSettings.mode === 'preserve') {
          setStatus('حالت حفظ کامل متن، حجم فایل را کاهش نداد. برای کاهش واقعی حجم، حالت هوشمند یا تصویری را انتخاب کنید.');
        } else {
          setError('پس از چند سطح فشرده‌سازی، حجم فایل کمتر نشد. کمترین حجم به‌دست‌آمده: ' + actualSize +
            '. فایل اصلی تغییر نکرد و خروجی تکراری ساخته نشد؛ وضوح پایین‌تر یا تقسیم سند را امتحان کنید.');
        }
        return;
      }

      const savedPercent = Math.max(0, Math.round((1 - candidate.blob.size / originalBytes) * 100));
      const profileName = compressionProfileName.trim() || 'تنظیمات فعلی';
      const outputName = 'PDF-Studio-' + safeName(profileName) + '-compressed.pdf';
      queueOutputs([{
        blob: candidate.blob,
        name: outputName,
        description: 'فشرده‌سازی با پروفایل «' + profileName + '» · حجم مبنای تقریبی ' +
          formatSize(originalBytes) + ' و خروجی ' + formatSize(candidate.blob.size) +
          ' (کاهش ' + savedPercent + '٪) · صفحات حفظشده: ' + candidate.preservedPages +
          ' · صفحات تصویری: ' + candidate.rasterizedPages +
          (pagePreservationIds.size ? ' · صفحات دارای ساختار محافظت‌شده برداری نگه داشته شدند.' : '') +
          (compressionMode === 'raster' && compressionSettings.mode === 'smart' ? ' · روش تصویری جایگزین اجرا شد.' : ''),
      }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'فشرده‌سازی فایل‌ها ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };
  const saveCompressionProfile = () => {
    const name = compressionProfileName.trim();
    if (!name) return setError('برای تنظیمات فشرده‌سازی نام وارد کنید.');
    setCompressionProfiles((previous) => [
      { id: crypto.randomUUID(), name, settings: { ...compressionSettings } },
      ...previous.filter((profile) => profile.name !== name),
    ]);
    setStatus('تنظیمات «' + name + '» ذخیره شد و با ساخت خروجی‌های بعدی از بین نمی‌رود.');
  };

  const applyCompressionProfile = (id: string) => {
    const profile = compressionProfiles.find((item) => item.id === id);
    if (!profile) return;
    setCompressionSettings({ ...profile.settings });
    setCompressionProfileName(profile.name);
    setCompressionEstimate(null);
  };

  const compressScans = async () => {
    await compressActivePdf();
  };

  const exportMerged = async (onlySelected = false) => {
    const items = onlySelected ? pages.filter((page) => page.selected) : pages;
    const signed = items.some((item) => documents.some((document) => document.id === item.documentId && document.hasProtectedFeatures));
    if (signed && !window.confirm('یک فایل دارای امضای دیجیتال یا فرم تعاملی است. استخراج/ادغام صفحات، امضای دیجیتال اصلی را معتبر نگه نمی‌دارد. فقط روی نسخه کپی ادامه می‌دهید؟')) return;
    setBusy(true);
    setError('');
    try {
      await buildPdf(
        items,
        onlySelected ? 'PDF-Studio-Selected-Pages.pdf' : 'PDF-Studio-Merged.pdf',
        onlySelected ? 'استخراج صفحات انتخاب‌شده در یک PDF مستقل' : 'ادغام همه صفحات در یک PDF مستقل',
      );
      setStatus(items.length + ' صفحه ساخته شد؛ فایل در بخش «فایل‌های آماده دانلود» قرار گرفت. فایل‌های ورودی و تنظیمات حفظ شدند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ساخت PDF ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const applyOutputPreset = (preset: 'custom' | 'shipPass' | 'guarantee' | 'standard') => {
    setOutputPreset(preset);
    if (preset === 'shipPass') {
      setPackageName('پاس کشتی');
      const patterns = PDF_STUDIO_PRESETS.shipPass.flatMap((item) => [...item.patterns]);
      const pageExpression = pageExpressionForMatches(pages, patterns);
      setSplitRows([{ id: crypto.randomUUID(), name: 'پاس کشتی', pageExpression }]);
      setStatus(pageExpression
        ? 'صفحات قبض انبار رو، قبض انبار پشت و مانیفست در یک PDF و به ترتیب فعلی صفحات قرار می‌گیرند.'
        : 'قالب پاس کشتی روی یک PDF تنظیم شد؛ برچسب صفحات را بررسی و در صورت نیاز شماره صفحات را دستی وارد کنید.');
    } else if (preset === 'guarantee') {
      setPackageName('درخواست ضمانتنامه');
      setSplitRows(PDF_STUDIO_PRESETS.guarantee.map((item) => ({
        id: crypto.randomUUID(), name: item.name, pageExpression: pageExpressionForMatches(pages, [...item.patterns]),
      })));
    } else if (preset === 'standard') {
      setPackageName('مدارک استاندارد');
      setSplitRows([{ id: crypto.randomUUID(), name: 'مدارک استاندارد', pageExpression: pages.length ? '1-' + pages.length : '' }]);
    } else {
      setPackageName('اسناد خروجی');
      setSplitRows([{ id: crypto.randomUUID(), name: 'سند خروجی', pageExpression: '' }]);
    }
  };

  const openQuickOutputPreset = (preset: 'shipPass' | 'standard') => {
    setActiveTool('split');
    setStudioTab('outputs');
    setOutputTools({ merge: false, split: true, compression: false, stamp: false });
    applyOutputPreset(preset);
  };

  const splitPdf = async () => {
    if (!pages.length) return setError('ابتدا فایل یا تصویر اضافه کنید.');
    const protectedIncluded = pages.some((item) => documents.some((document) => document.id === item.documentId && document.hasProtectedFeatures));
    setBusy(true);
    setError('');
    try {
      if (outputPreset === 'standard') {
        if (protectedIncluded && !window.confirm('بعضی صفحات امضای دیجیتال یا فرم محافظت‌شده دارند. ترکیب یا استخراج ممکن است اعتبار امضا را از بین ببرد؛ فایل‌های اصلی دست‌نخورده می‌مانند. فقط روی نسخه خروجی ادامه می‌دهید؟')) return;
        const sourceBytes = await createPdfBytes(pages);
        if (sourceBytes.byteLength <= 2 * 1024 * 1024) {
          queueOutputs([{
            blob: new Blob([toArrayBuffer(sourceBytes)], { type: 'application/pdf' }),
            name: safeName(packageName) + '.pdf',
            description: 'PDF استاندارد · ' + formatSize(sourceBytes.byteLength) + ' · زیر سقف ۲ مگابایت',
          }]);
          setStatus('خروجی استاندارد با حجم ' + formatSize(sourceBytes.byteLength) + ' آماده دانلود است؛ محیط کاری حفظ شد.');
          return;
        }
        if (!window.confirm('برای رساندن خروجی استاندارد به سقف ۲ مگابایت، صفحات به تصویر فشرده تبدیل می‌شوند؛ متن قابل جست‌وجو، فرم‌ها، لینک‌ها و لایه‌ها در نسخه خروجی حفظ نمی‌شوند. فایل‌های اصلی بدون تغییر می‌مانند. ادامه می‌دهید؟')) return;
        const result = await compressPagesToTarget(pages, 2 * 1024 * 1024);
        queueOutputs([{
          blob: result.blob,
          name: safeName(packageName) + '.pdf',
          description: 'PDF استاندارد فشرده · ' + formatSize(result.blob.size) +
            ' · وضوح ' + result.scale.toFixed(2) + ' · کیفیت ' + Math.round(result.quality * 100) + '٪',
        }]);
        setStatus('خروجی استاندارد آماده دانلود است: ' + formatSize(result.blob.size) + '؛ محیط کاری حفظ شد.');
        return;
      }

      if (protectedIncluded && !window.confirm('تقسیم فایل دارای امضای دیجیتال یا فرم تعاملی، اعتبار امضای اصلی را حفظ نمی‌کند. فقط روی نسخه کپی ادامه می‌دهید؟')) return;
      const outputFiles: Array<{ name: string; bytes: Uint8Array }> = [];
      const outputNames = new Set<string>();
      for (let index = 0; index < splitRows.length; index += 1) {
        const row = splitRows[index];
        if (!row.name.trim()) throw new Error('نام هر خروجی را وارد کنید.');
        const pageNumbers = parsePageSelection(row.pageExpression, pages.length);
        const items = pageNumbers.map((pageNumber) => pages[pageNumber - 1]);
        const fileName = safeName(row.name.trim()) + '.pdf';
        if (outputNames.has(fileName)) throw new Error('نام خروجی تکراری است: ' + row.name);
        outputNames.add(fileName);
        outputFiles.push({ name: fileName, bytes: await createPdfBytes(items) });
      }
      if (!outputFiles.length) throw new Error('حداقل یک بخش برای خروجی تعریف کنید.');
      queueOutputs(outputFiles.map((item) => ({
        name: item.name,
        blob: new Blob([toArrayBuffer(item.bytes)], { type: 'application/pdf' }),
        description: 'بخش تفکیک‌شده از بسته «' + packageName + '»',
      })));
      setStatus(outputFiles.length + ' فایل PDF جداگانه آماده دانلود است؛ هرکدام دکمه دانلود مستقل دارد. هیچ ZIP ساخته نشد و فایل‌های ورودی حفظ شدند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ساخت خروجی‌ها ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };
  const extractPdfText = async (withOcr: boolean) => {
    const extractionPages = selectedPages.length ? selectedPages : pages;
    if (!extractionPages.length) return setError('ابتدا فایل PDF یا اسکن را اضافه کنید.');
    setBusy(true);
    setError('');
    setRecognitionProgress(withOcr ? 'آماده‌سازی استخراج متن و OCR…' : 'آماده‌سازی استخراج متن PDF…');
    const previewDocuments = new Map<string, any>();
    const extractedPages: Array<{ fileName: string; pageNumber: number; text: string }> = [];
    let worker: PdfOcrWorker | null = null;
    try {
      for (let index = 0; index < extractionPages.length; index += 1) {
        const item = extractionPages[index];
        const documentMeta = documents.find((document) => document.id === item.documentId);
        const source = sourcePdfs.current.get(item.documentId);
        if (!documentMeta || !source) continue;
        let preview = previewDocuments.get(item.documentId);
        if (!preview) {
          preview = await loadPdfDocumentFromFile(source.file);
          previewDocuments.set(item.documentId, preview);
        }
        setRecognitionProgress('استخراج متن صفحه ' + (index + 1) + ' از ' + extractionPages.length + '…');
        const sourcePage = await preview.getPage(item.pageIndex + 1);
        let pageText = '';
        try {
          const textContent = await sourcePage.getTextContent();
          pageText = (textContent.items as any[])
            .map((entry: any) => {
              const value = typeof entry.str === 'string' ? entry.str : '';
              return value + (entry.hasEOL ? '\n' : ' ');
            })
            .join('')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();

          if (withOcr && pageText.length < 5) {
            if (!worker) {
              setRecognitionProgress('راه‌اندازی OCR محلی فارسی و انگلیسی…');
              worker = await createPdfOcrWorker((phase, progress) => {
                setRecognitionProgress(formatPdfOcrProgress(phase, progress));
              });
            }
            setRecognitionProgress('خواندن اسکن صفحه ' + (index + 1) + ' از ' + extractionPages.length + ' با OCR…');
            const baseViewport = sourcePage.getViewport({ scale: 1 });
            const scale = Math.min(2.2, 1700 / Math.max(baseViewport.width, baseViewport.height));
            const viewport = sourcePage.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            try {
              const context = canvas.getContext('2d', { alpha: false });
              if (!context) throw new Error('آماده‌سازی تصویر برای OCR ناموفق بود.');
              context.fillStyle = '#fff';
              context.fillRect(0, 0, canvas.width, canvas.height);
              await sourcePage.render({ canvasContext: context, viewport }).promise;
              const result = await worker.recognize(canvas);
              pageText = String((result.data as any)?.text || '').trim();
            } finally {
              canvas.width = 1;
              canvas.height = 1;
            }
          }
        } finally {
          sourcePage.cleanup();
        }
        extractedPages.push({ fileName: documentMeta.file.name, pageNumber: item.pageIndex + 1, text: pageText });
        if (index % 2 === 0) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }

      if (!extractedPages.some((page) => page.text.trim())) {
        throw new Error(withOcr
          ? 'از صفحات انتخاب‌شده متنی استخراج نشد؛ کیفیت تصویر یا زبان سند را بررسی کنید.'
          : 'لایه متنی قابل انتخاب پیدا نشد. برای اسناد اسکن‌شده، گزینه «استخراج TXT همراه OCR» را اجرا کنید.');
      }
      const text = formatPdfTextExport(extractedPages);
      const sourceNames = [...new Set(extractedPages.map((page) => page.fileName))];
      const baseName = sourceNames.length === 1
        ? sourceNames[0].replace(/\.[^.]+$/, '')
        : (packageName.trim() || 'PDF-Export');
      queueOutputs([{
        blob: new Blob([text], { type: 'text/plain;charset=utf-8' }),
        name: safeName(baseName) + '-text.txt',
        description: withOcr ? 'متن PDF همراه OCR فارسی و انگلیسی برای صفحات اسکن‌شده' : 'استخراج لایه متنی PDF بدون OCR',
      }]);
      setStatus('فایل TXT از ' + extractedPages.length + ' صفحه آماده شد؛ فایل PDF اصلی تغییر نکرد.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'استخراج متن PDF ناموفق بود.');
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      await Promise.all([...previewDocuments.values()].map((preview) => preview.destroy().catch(() => undefined)));
      setRecognitionProgress('');
      setBusy(false);
    }
  };

  const openSaveFolderPicker = async (outputIds: string[]) => {
    const targets = readyOutputs.filter((output) => outputIds.includes(output.id));
    if (!targets.length) return setError('هیچ خروجی آماده‌ای برای ذخیره انتخاب نشده است.');
    setSaveOutputIds(targets.map((output) => output.id));
    setSaveFolderProgress('');
    if (!isCloudflareD1AuthHost()) {
      try {
        const files = targets.map((output) => new File([output.blob], output.name, {
          type: output.blob.type || (output.name.toLowerCase().endsWith('.txt') ? 'text/plain;charset=utf-8' : 'application/pdf'),
          lastModified: Date.now(),
        }));
        const transferId = await createAppFileTransfer(files, 'file-manager');
        navigate('/file-manager?fileTransfer=' + encodeURIComponent(transferId));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'انتقال خروجی به فایل‌منیجر ناموفق بود.');
      }
      return;
    }
    setSaveFolderOpen(true);
    setSaveFolderLoading(true);
    setError('');
    try {
      const archive = await getCloudflareFileManagerArchiveStatus();
      if (!archive.configured) throw new Error('آرشیو تلگرام برای فایل‌منیجر فعال نیست؛ ابتدا اتصال آرشیو فایل را در تنظیمات بررسی کنید.');
      const result = await listCloudflareFileManagerFolders();
      const eligible = result.folders.filter((folder) => Boolean(folder.shipment_id) ||
        (Boolean(folder.client_id) && ['client', 'custom'].includes(folder.folder_type)));
      if (!eligible.length) throw new Error('پوشه قابل ذخیره‌سازی در فایل‌منیجر پیدا نشد.');
      setSaveFolders(result.folders);
      setSaveFolderId((current) => eligible.some((folder) => folder.id === current) ? current : eligible[0].id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دریافت پوشه‌های فایل‌منیجر ناموفق بود.');
      setSaveFolderOpen(false);
    } finally {
      setSaveFolderLoading(false);
    }
  };

  const saveOutputsToSelectedFolder = async () => {
    const folder = saveFolders.find((item) => item.id === saveFolderId);
    const targets = readyOutputs.filter((output) => saveOutputIds.includes(output.id));
    if (!folder) return setError('پوشه مقصد را انتخاب کنید.');
    if (!targets.length) return setError('خروجی‌های انتخاب‌شده دیگر در فهرست موجود نیستند.');
    setSaveFolderSaving(true);
    setSaveFolderProgress('در حال بررسی مقصد آرشیو تلگرام…');
    setError('');
    let saved = 0;
    try {
      const archive = await getCloudflareFileManagerArchiveStatus();
      if (!archive.configured) throw new Error('مقصد آرشیو تلگرام در حال حاضر آماده نیست.');
      for (const output of targets) {
        const file = new File([output.blob], output.name, {
          type: output.blob.type || (output.name.toLowerCase().endsWith('.txt') ? 'text/plain;charset=utf-8' : 'application/pdf'),
          lastModified: Date.now(),
        });
        if (file.size > 20 * 1024 * 1024) {
          throw new Error('حجم «' + output.name + '» از سقف ۲۰ مگابایت آرشیو فعلی تلگرام بیشتر است؛ فایل برای دانلود محلی آماده می‌ماند.');
        }
        setSaveFolderProgress('در حال ذخیره ' + (saved + 1) + ' از ' + targets.length + ': ' + output.name);
        const documentType = output.name.toLowerCase().endsWith('.txt') ? 'PDF_TEXT_EXPORT' : 'PDF_STUDIO_OUTPUT';
        const idempotencyKey = await createCloudflareFileManagerUploadIdempotencyKey(file, {
          folderId: folder.id,
          documentType,
          documentName: output.name,
          tags: ['PDF Studio'],
          operationSections: [],
        });
        await uploadCloudflareFileManagerFile(file, {
          folderId: folder.id,
          documentType,
          documentName: output.name,
          tags: ['PDF Studio'],
          operationSections: [],
          idempotencyKey,
        });
        saved += 1;
      }
      setSaveFolderOpen(false);
      setSaveFolderProgress('');
      setStatus(saved + ' فایل مستقیماً در پوشه «' + (folder.relative_path || folder.display_name) + '» و آرشیو تلگرام ذخیره شد؛ خروجی‌ها و فایل‌های اصلی در PDF Studio باقی ماندند.');
    } catch (reason) {
      const detail = reason instanceof Error ? reason.message : 'ذخیره در پوشه فایل‌منیجر ناموفق بود.';
      setError(saved ? saved + ' فایل ذخیره شد؛ ادامه ارسال متوقف شد: ' + detail : detail);
    } finally {
      setSaveFolderSaving(false);
    }
  };

  const addTextStamp = async () => {
    const text = selectedText.trim();
    if (!text) return setError('متن مهر یا یادداشت را وارد کنید.');
    const targets = selectedPages.length ? selectedPages : pages;
    if (!targets.length) return setError('ابتدا PDF اضافه کنید.');
    if (targets.some((item) => documents.some((document) => document.id === item.documentId && document.hasProtectedFeatures)) && !window.confirm('افزودن مهر یا متن به فایل دارای امضای دیجیتال یا فرم تعاملی، اعتبار امضای اصلی را حفظ نمی‌کند. فقط روی نسخه کپی ادامه می‌دهید؟')) return;
    setBusy(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 220;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('ساخت متن تصویری ناموفق بود.');
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.direction = 'rtl';
      context.textAlign = 'right';
      context.fillStyle = '#142b55';
      context.font = 'bold 62px Tahoma, Arial, sans-serif';
      context.fillText(text, 1160, 128, 1120);
      const imageBytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        canvas.toBlob(async (blob) => {
          if (!blob) return reject(new Error('ساخت تصویر متن ناموفق بود.'));
          resolve(await blob.arrayBuffer());
        }, 'image/png');
      });
      const grouped = new Map<string, PageItem[]>();
      for (const item of targets) grouped.set(item.documentId, [...(grouped.get(item.documentId) || []), item]);
      for (const [documentId, items] of grouped) {
        const original = await getSourcePdf(documentId);
        const source = await PDFDocument.load(await original.save());
        const png = await source.embedPng(imageBytes);
        for (const item of items) {
          const page = source.getPage(item.pageIndex);
          const size = page.getSize();
          page.drawImage(png, { x: 28, y: 28, width: Math.min(240, size.width - 56), height: Math.min(44, size.height - 56) });
        }
        const bytes = await source.save({ useObjectStreams: true });
        const fileName = documents.find((document) => document.id === documentId)?.file.name || 'document.pdf';
        queueOutputs([{
          blob: new Blob([toArrayBuffer(bytes)], { type: 'application/pdf' }),
          name: safeName(fileName) + '-annotated.pdf',
          description: 'نسخه دارای متن یا مهر تصویری؛ فایل اصلی در محیط باقی ماند.',
        }]);
      }
      setStatus('نسخه‌های مهرشده آماده دانلود هستند؛ فایل‌های ورودی و صفحات فعلی در محیط باقی ماندند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'درج متن ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };

  const addImageStamp = async (file?: File) => {
    if (!file) return;
    const targets = selectedPages.length ? selectedPages : pages;
    if (!targets.length) return setError('ابتدا PDF اضافه کنید.');
    if (targets.some((item) => documents.some((document) => document.id === item.documentId && document.hasProtectedFeatures)) && !window.confirm('افزودن مهر یا امضا به فایل دارای امضای دیجیتال یا فرم تعاملی، اعتبار امضای اصلی را حفظ نمی‌کند. فقط روی نسخه کپی ادامه می‌دهید؟')) return;
    setBusy(true);
    setError('');
    try {
      const bytes = await file.arrayBuffer();
      const groups = new Map<string, PageItem[]>();
      for (const item of targets) groups.set(item.documentId, [...(groups.get(item.documentId) || []), item]);
      for (const [documentId, items] of groups) {
        const original = await getSourcePdf(documentId);
        const source = await PDFDocument.load(await original.save());
        const image = file.type === 'image/png' ? await source.embedPng(bytes) : await source.embedJpg(bytes);
        for (const item of items) {
          const page = source.getPage(item.pageIndex);
          const size = page.getSize();
          const ratio = Math.min(1, 150 / image.width, 76 / image.height);
          const width = image.width * ratio;
          const height = image.height * ratio;
          page.drawImage(image, { x: size.width - width - 24, y: 24, width, height });
        }
        const outputBytes = await source.save({ useObjectStreams: true });
        const fileName = documents.find((document) => document.id === documentId)?.file.name || 'document.pdf';
        queueOutputs([{
          blob: new Blob([toArrayBuffer(outputBytes)], { type: 'application/pdf' }),
          name: safeName(fileName) + '-signed.pdf',
          description: 'نسخه دارای تصویر مهر یا امضا؛ فایل اصلی در محیط باقی ماند.',
        }]);
      }
      setStatus('نسخه‌های دارای مهر یا امضا آماده دانلود هستند؛ فایل‌های ورودی در محیط باقی ماندند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'افزودن تصویر ناموفق بود.');
    } finally {
      setBusy(false);
      if (imageRef.current) imageRef.current.value = '';
    }
  };

  const loadFileManagerRows = useCallback(async () => {
    if (!organizationId) throw new Error('سازمان کاربر برای دسترسی به فایل‌منیجر مشخص نیست.');
    setFileManagerLoading(true);
    try {
      const { data: folderData, error: folderError } = await supabase.from('file_manager_folders')
        .select('id,parent_id,display_name,folder_type')
        .eq('organization_id', organizationId)
        .order('display_name', { ascending: true });
      if (folderError) throw folderError;
      const folderRows = (folderData || []) as FileManagerFolder[];
      setFileManagerFolders(folderRows);
      const allRows: FileManagerRow[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error: filesError } = await supabase.from('file_manager_files')
          .select('id,folder_id,file_asset_id,original_name,mime_type,size_bytes,storage_path,metadata,created_at')
          .eq('organization_id', organizationId)
          .eq('is_archived', false)
          .order('created_at', { ascending: false })
          .range(offset, offset + 499);
        if (filesError) throw filesError;
        const batch = (data || []) as FileManagerRow[];
        allRows.push(...batch);
        if (batch.length < 500) break;
      }
      setFileManagerRows(allRows.filter((row) => {
        const type = (row.mime_type || '').toLowerCase();
        return type === 'application/pdf' || type === 'image/png' || type === 'image/jpeg' || /\.(pdf|png|jpe?g)$/i.test(row.original_name);
      }));
    } finally {
      setFileManagerLoading(false);
    }
  }, [organizationId]);

  const openFileManager = async () => {
    setFileManagerOpen(true);
    setFileManagerCurrentFolderId(null);
    setFileManagerSearch('');
    setFileManagerSearchAll(false);
    setError('');
    try {
      await loadFileManagerRows();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'دریافت فهرست فایل‌منیجر ناموفق بود.');
    }
  };

  const loadSelectedFromFileManager = async () => {
    const selected = fileManagerRows.filter((row) => selectedFileManagerIds.has(row.id));
    if (!selected.length) return setError('حداقل یک فایل از فایل‌منیجر انتخاب کنید.');
    setBusy(true);
    setError('');
    setStatus('در حال دریافت فایل‌های انتخاب‌شده از فایل‌منیجر…');
    try {
      const imported: File[] = [];
      for (const row of selected) {
        let blob: Blob;
        const aliasId = typeof row.metadata?.copyAliasFileAssetId === 'string' ? row.metadata.copyAliasFileAssetId : '';
        if (aliasId || row.file_asset_id) {
          blob = await downloadTelegramArchivedFile(aliasId || row.file_asset_id!);
        } else if (row.storage_path) {
          const { data, error: storageError } = await supabase.storage.from('customs_documents').download(row.storage_path);
          if (storageError) throw storageError;
          blob = data;
        } else {
          throw new Error('مسیر بازیابی فایل «' + row.original_name + '» ثبت نشده است.');
        }
        imported.push(new File([blob], row.original_name, { type: row.mime_type || blob.type || 'application/pdf', lastModified: Date.now() }));
      }
      setFileManagerOpen(false);
      setSelectedFileManagerIds(new Set());
      await loadFiles(imported);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'فراخوانی فایل‌ها ناموفق بود.');
      setBusy(false);
    }
  };

  const toggleFileManagerSelection = (id: string) => {
    setSelectedFileManagerIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const addSampleFieldMapping = () => {
    const pageNumber = Number(sampleMapPage);
    const selection = sampleSelection;
    if (!sampleFile || !sampleMapField || !Number.isSafeInteger(pageNumber) || pageNumber < 1 || !selection ||
        selection.width < 0.005 || selection.height < 0.005) {
      setError('ابتدا روی پیش‌نمایش صفحه، کادر فیلد را با کشیدن انگشت یا ماوس مشخص کن.');
      return;
    }
    const { x, y, width, height } = selection;
    if (sampleFieldMappings.some(mapping => mapping.field_key === sampleMapField && mapping.page_number === pageNumber)) {
      setError('برای این فیلد در همین صفحه یک نقشه وجود دارد.');
      return;
    }
    setSampleFieldMappings(previous => [...previous, {
      id: crypto.randomUUID(), field_key: sampleMapField, page_number: pageNumber,
      x, y, width, height,
    }]);
    setError('');
  };
  const recognitionFieldOptions = [
    ...(RECOGNITION_DOC_TYPES.find(item => item.value === sampleDocumentType)?.fields || []),
    ...recognitionCustomFields.filter(item => item.document_type === sampleDocumentType).map(item => item.field_key),
  ];
  const recognitionFieldLabel = (key:string) => recognitionCustomFields.find(item=>item.field_key===key)?.display_label || RECOGNITION_FIELD_LABELS[key] || key;
  const createCustomRecognitionField = async () => {
    const displayLabel = newRecognitionFieldLabel.trim();
    if (!displayLabel) { setError('نام فیلد جدید را وارد کن.'); return; }
    if (displayLabel.length > 100) { setError('نام فیلد حداکثر ۱۰۰ نویسه باشد.'); return; }
    setCustomFieldSaving(true); setError('');
    try {
      const response = await fetch('/api/pdf-recognition/fields', {
        method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({documentType:sampleDocumentType,displayLabel}),
      });
      const payload = await response.json().catch(()=>({}));
      if (!response.ok || !payload.ok || !payload.field) throw new Error(payload.error || 'ساخت فیلد جدید ناموفق بود.');
      const field = payload.field as RecognitionCustomField;
      setRecognitionCustomFields(previous => previous.some(item=>item.id===field.id)?previous:[...previous,field]);
      setSampleMapField(field.field_key);
      setNewRecognitionFieldLabel('');
      setStatus(payload.duplicate?'این فیلد از قبل وجود داشت و انتخاب شد.':'فیلد جدید ذخیره شد و به فهرست همین نوع سند اضافه شد.');
    } catch (reason) {
      setError(reason instanceof Error?reason.message:'ساخت فیلد جدید ناموفق بود.');
    } finally { setCustomFieldSaving(false); }
  };
  const analyzeAndSaveSample = async () => {
    if (!sampleFile) return setError('ابتدا یک PDF نمونه انتخاب کنید.');
    if (!RECOGNITION_DOC_TYPES.some(item => item.value === sampleDocumentType)) return setError('نوع سند نمونه معتبر نیست.');
    if (!sampleFieldMappings.length) return setError('حداقل یک فیلد را به صفحه و محل آن در نمونه وصل کن.');
    if (!sampleMaskingReviewed) return setError('پس از بررسی پیش‌نمایش، پوشاندن نام‌ها، مبالغ و شناسه‌ها را تأیید کن.');
    setTrainingBusy(true);
    setTrainingProgress('آماده‌سازی نمونه در همین دستگاه…');
    setError('');
    try {
      const isImage = /^image\//i.test(sampleFile.type) || /\.(png|jpe?g)$/i.test(sampleFile.name);
      let pdf: any;
      if (isImage) {
        const sourceBytes = await sampleFile.arrayBuffer();
        const imagePdf = await PDFDocument.create();
        const image = sampleFile.type === 'image/png' || /\.png$/i.test(sampleFile.name)
          ? await imagePdf.embedPng(sourceBytes)
          : await imagePdf.embedJpg(sourceBytes);
        const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
        const width = image.width * scale;
        const height = image.height * scale;
        const page = imagePdf.addPage([width, height]);
        page.drawImage(image, { x: 0, y: 0, width, height });
        const pdfBytes = await imagePdf.save();
        pdf = await getDocument({ data: new Uint8Array(pdfBytes) }).promise;
      } else {
        // Sample PDFs use the same bounded range transport as the main workspace;
        // never read a large sample into one contiguous mobile-browser buffer.
        pdf = await loadPdfDocumentFromFile(sampleFile, { preview: true });
      }
      const samplePageCount = pdf.numPages;
      const pageFeatures: DocumentPageFeatures[] = [];
      let worker: PdfOcrWorker | null = null;
      try {
        if (samplePageCount > 100) throw new Error('برای آموزش هر نمونه حداکثر ۱۰۰ صفحه مجاز است؛ لطفاً نمونه را کوتاه‌تر کنید.');
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          setTrainingProgress('تحلیل صفحه ' + pageNumber + ' از ' + pdf.numPages + '…');
          const page = await pdf.getPage(pageNumber);
          try {
            const unitViewport = page.getViewport({ scale: 1 });
            const textContent = await page.getTextContent();
            let features = buildDocumentPageFeatures(textContent.items as any[], unitViewport.width, unitViewport.height);
            if (features.tokens.length < 4) {
              if (!worker) {
                setTrainingProgress('بارگذاری موتور OCR محلی فارسی و انگلیسی…');
                worker = await createPdfOcrWorker((phase, progress) => {
                  const labels: Record<string, string> = {
                    'loading tesseract core': 'بارگذاری هسته OCR',
                    'initializing tesseract': 'راه‌اندازی موتور OCR',
                    'loading language traineddata': 'بارگذاری زبان فارسی و انگلیسی',
                    'initializing api': 'آماده‌سازی تشخیص متن',
                    'recognizing text': 'خواندن متن اسکن',
                  };
                  const label = labels[phase] || 'آماده‌سازی OCR';
                  setTrainingProgress(label + (progress > 0 ? ' · ' + Math.round(progress * 100) + '٪' : '…'));
                });
              }
              const viewport = page.getViewport({ scale: Math.min(2.4, 1800 / Math.max(unitViewport.width, unitViewport.height)) });
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.ceil(viewport.width));
              canvas.height = Math.max(1, Math.ceil(viewport.height));
              try {
                const context = canvas.getContext('2d', { alpha: false });
                if (!context) throw new Error('امکان آماده‌سازی تصویر نمونه برای OCR وجود ندارد.');
                context.fillStyle = '#fff';
                context.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: context, viewport }).promise;
                setTrainingProgress('خواندن متن صفحه ' + pageNumber + ' از ' + pdf.numPages + '…');
                const result = await worker.recognize(canvas);
                const ocrData = result.data as any;
                const ocrWords = (ocrData.words || []).map((word: any) => ({
                  text: word.text,
                  bbox: word.bbox,
                  confidence: word.confidence,
                }));
                features = buildDocumentPageFeaturesFromText(ocrData.text || '', ocrWords, canvas.width, canvas.height);
              } finally {
                canvas.width = 1;
                canvas.height = 1;
              }
            }
            pageFeatures.push(features);
          } finally {
            page.cleanup();
          }
        }
      } finally {
        await worker?.terminate();
        await pdf.destroy();
      }
      if (sampleFieldMappings.some(mapping => mapping.page_number > samplePageCount)) throw new Error('شماره صفحه یکی از نقشه‌ها از تعداد صفحات نمونه بیشتر است.');
      const maskTerms = sampleMaskTerms.split(/[،,;\\n]/).map(value => value.trim()).filter(Boolean).slice(0, 100);
      const anonymizedPages = pageFeatures.map(features => anonymizeDocumentPageFeatures(features, maskTerms));
      setTrainingProgress('ارسال الگوی ناشناس به پایگاه اطلاعات…');
      const requestController = new AbortController();
      const requestTimeout = window.setTimeout(() => requestController.abort(), 45_000);
      let response: Response;
      try {
        response = await fetch('/api/pdf-recognition/samples', {
          method: 'POST', credentials: 'same-origin', signal: requestController.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
          documentType: sampleDocumentType, pageCount: samplePageCount,
          sourceMimeType: sampleFile.type || (/\\.png$/i.test(sampleFile.name) ? 'image/png' : /\\.jpe?g$/i.test(sampleFile.name) ? 'image/jpeg' : 'application/pdf'),
          maskingApplied: true, maskingReviewed: sampleMaskingReviewed, maskTerms,
          features: { version: 1, featureSource: 'anonymized-text-and-layout', pages: anonymizedPages },
          fieldMappings: sampleFieldMappings.map(({ field_key, page_number, x, y, width, height }) => ({
            fieldKey: field_key, pageNumber: page_number, x, y, width, height,
          })),
          }),
        });
      } catch (requestError) {
        if (requestController.signal.aborted) throw new Error('پاسخ سرور برای ذخیره نمونه دریافت نشد؛ اتصال را بررسی و دوباره تلاش کنید.');
        throw requestError;
      } finally {
        window.clearTimeout(requestTimeout);
      }
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'ذخیره الگوی ناشناس در D1 ناموفق بود.');
      if (payload.duplicate) {
        await loadRecognitionSamples();
        setStatus('الگوی ناشناس مشابه از قبل وجود دارد؛ نمونه تکراری ذخیره نشد.');
        return;
      }
      if (!payload.sample) throw new Error('نمونه ذخیره نشد.');
      const savedSample = payload.sample as RecognitionSample;
      setRecognitionSamples((previous) => [savedSample!, ...previous.filter((item) => item.id !== savedSample!.id)]);
      setPages((previous) => previous.map((page) => {
        const match = recognizeDocumentPage(page.features, [savedSample]);
        return match && match.confidence >= 0.2
          ? { ...page, label: match.documentType }
          : page;
      }));
      const documentTypeLabel = RECOGNITION_DOC_TYPES.find(item => item.value === sampleDocumentType)?.label || sampleDocumentType;
      setStatus('نمونه ناشناس «' + documentTypeLabel + '» در D1 ذخیره شد؛ فایل اصلی و نام آن ارسال نشد. ویژگی‌های حساس نیز قبل از ذخیره پوشانده شدند.');
      setSampleFieldMappings([]);
      setSampleMaskingReviewed(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تحلیل یا ذخیره نمونه ناموفق بود.');
    } finally {
      setTrainingBusy(false);
      setTrainingProgress('');
      if (sampleInputRef.current) sampleInputRef.current.value = '';
    }
  };

  const runWorkspaceRecognition = async (withOcr: boolean) => {
    if (!pages.length) return setError('ابتدا فایل‌های موردنظر را اضافه کنید.');
    if (!recognitionSamples.length) return setError('ابتدا چند نمونه برچسب‌گذاری‌شده در آزمایشگاه تشخیص ذخیره کنید.');
    setBusy(true);
    setRecognitionProgress('مقایسه با الگوهای ذخیره‌شده…');
    setError('');
    let worker: PdfOcrWorker | null = null;
    const previewDocuments = new Map<string, any>();
    let matched = 0;
    try {
      const nextPages: PageItem[] = [];
      for (let index = 0; index < pages.length; index += 1) {
        const pageItem = pages[index];
        let features = pageItem.features;
        let pageArea = pageItem.pageArea;
        const source = sourcePdfs.current.get(pageItem.documentId);
        if (!withOcr && features.tokens.length < 4 && source) {
          let preview = previewDocuments.get(pageItem.documentId);
          if (!preview) {
            preview = await loadPdfDocumentFromFile(source.file);
            previewDocuments.set(pageItem.documentId, preview);
          }
          setRecognitionProgress('خواندن متن PDF صفحه ' + (index + 1) + ' از ' + pages.length + '…');
          const sourcePage = await preview.getPage(pageItem.pageIndex + 1);
          try {
            const viewport = sourcePage.getViewport({ scale: 1 });
            pageArea = viewport.width * viewport.height;
            const textContent = await sourcePage.getTextContent();
            const boundedItems = (textContent.items as any[])
              .slice(0, 1200)
              .map((item: any) => ({
                ...item,
                str: typeof item.str === 'string' ? item.str.slice(0, 256) : '',
              }));
            features = buildDocumentPageFeatures(boundedItems, viewport.width, viewport.height);
          } finally {
            sourcePage.cleanup();
          }
        } else if (withOcr && features.tokens.length < 4 && source) {
          if (!worker) {
            setRecognitionProgress('راه‌اندازی OCR محلی فارسی/انگلیسی…');
            worker = await createPdfOcrWorker((phase, progress) => {
              setRecognitionProgress(formatPdfOcrProgress(phase, progress));
            });
          }
          let preview = previewDocuments.get(pageItem.documentId);
          if (!preview) {
            preview = await loadPdfDocumentFromFile(source.file);
            previewDocuments.set(pageItem.documentId, preview);
          }
          setRecognitionProgress('خواندن متن اسکن صفحه ' + (index + 1) + ' از ' + pages.length + '…');
          const sourcePage = await preview.getPage(pageItem.pageIndex + 1);
          try {
            const unitViewport = sourcePage.getViewport({ scale: 1 });
            pageArea = unitViewport.width * unitViewport.height;
            const scale = Math.min(2.4, 1800 / Math.max(unitViewport.width, unitViewport.height));
            const viewport = sourcePage.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.ceil(viewport.width));
            canvas.height = Math.max(1, Math.ceil(viewport.height));
            try {
              const context = canvas.getContext('2d', { alpha: false });
              if (!context) throw new Error('امکان آماده‌سازی اسکن برای OCR وجود ندارد.');
              context.fillStyle = '#fff';
              context.fillRect(0, 0, canvas.width, canvas.height);
              await sourcePage.render({ canvasContext: context, viewport }).promise;
              const result = await worker.recognize(canvas);
              const ocrData = result.data as any;
              const words = (ocrData.words || []).map((word: any) => ({
                text: word.text,
                bbox: word.bbox,
                confidence: word.confidence,
              }));
              features = buildDocumentPageFeaturesFromText(ocrData.text || '', words, canvas.width, canvas.height);
            } finally {
              canvas.width = 1;
              canvas.height = 1;
            }
          } finally {
            sourcePage.cleanup();
          }
        }
        const match = recognizeDocumentPage(features, recognitionSamples);
        if (match && match.confidence >= 0.2) matched += 1;
        nextPages.push({
          ...pageItem,
          features,
          pageArea,
          metadataLoaded: true,
          metadataSkipped: false,
          ...(match && match.confidence >= 0.2 ? { label: match.documentType } : {}),
        });
      }
      setPages(nextPages);
      setStatus(matched + ' صفحه با الگوهای ذخیره‌شده تطبیق داده شد؛ ' + (withOcr ? 'OCR برای صفحات تصویری هم اجرا شد.' : 'صفحات اسکن‌شده OCR نشدند.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تشخیص اسناد ناموفق بود.');
    } finally {
      await worker?.terminate();
      await Promise.all([...previewDocuments.values()].map((preview) => preview.destroy().catch(() => undefined)));
      setBusy(false);
      setRecognitionProgress('');
    }
  };

  const deleteRecognitionSample = async (sample: RecognitionSample) => {
    if (!window.confirm('الگوی «' + sample.document_type + '» از فهرست فعال خارج شود؟ حذف فیزیکی انجام نمی‌شود.')) return;
    setRecognitionLoading(true);
    try {
      const response = await fetch('/api/pdf-recognition/samples/' + encodeURIComponent(sample.id), { method: 'DELETE', credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.ok) throw new Error(payload.error || 'حذف نرم الگو ناموفق بود.');
      setRecognitionSamples((previous) => previous.filter((item) => item.id !== sample.id));
      setStatus('الگوی تشخیص از فهرست فعال خارج شد؛ داده به‌صورت نرم نگهداری می‌شود.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'حذف الگو ناموفق بود.');
    } finally {
      setRecognitionLoading(false);
    }
  };

  const canOpenRecognition = ['owner', 'admin', 'broker', 'accountant', 'warehouse'].includes(String(profile?.role || ''));
  const studioTools: Array<{ id: PdfStudioTool; label: string; description: string; icon: React.ElementType; iconClass: string; enabled: boolean }> = [
    { id: 'pages', label: 'مدیریت صفحات', description: 'مرتب‌سازی، چرخش، انتخاب و حذف صفحات', icon: FileText, iconClass: 'bg-blue-500/10 text-blue-500', enabled: true },
    { id: 'merge', label: 'ادغام و استخراج', description: 'ترکیب فایل‌ها یا خروجی از صفحات انتخابی', icon: Files, iconClass: 'bg-cyan-500/10 text-cyan-500', enabled: true },
    { id: 'split', label: 'تفکیک PDF', description: 'تقسیم سند و ساخت بسته‌های جداگانه', icon: Scissors, iconClass: 'bg-orange-500/10 text-orange-500', enabled: true },
    { id: 'compression', label: 'فشرده‌سازی', description: 'کاهش حجم با کنترل کیفیت و خوانایی', icon: FileDown, iconClass: 'bg-emerald-500/10 text-emerald-500', enabled: true },
    { id: 'stamp', label: 'مهر و امضا', description: 'افزودن نوشته یا تصویر مهر روی صفحات', icon: Stamp, iconClass: 'bg-amber-500/10 text-amber-500', enabled: true },
    { id: 'text', label: 'استخراج متن و OCR', description: 'تبدیل متن PDF یا اسکن به فایل متنی', icon: FileImage, iconClass: 'bg-teal-500/10 text-teal-500', enabled: pdfToolkitEnabled },
    { id: 'recognition', label: 'آزمایشگاه تشخیص', description: 'آموزش الگوها و بررسی محدودهٔ فیلدها', icon: Sparkles, iconClass: 'bg-violet-500/10 text-violet-500', enabled: canOpenRecognition },
    { id: 'scanner', label: 'اسکن با دوربین', description: 'گرفتن تصویر سند و تبدیل آن به PDF', icon: Camera, iconClass: 'bg-rose-500/10 text-rose-500', enabled: true },
  ];
  const activeToolMeta = studioTools.find((tool) => tool.id === activeTool) || { label: 'PDF Studio', description: 'ابزارهای مدیریت و آماده‌سازی اسناد PDF', icon: FileText, iconClass: 'bg-blue-500/10 text-blue-500', enabled: true };
  const ActiveToolIcon = activeToolMeta.icon;

  const openStudioTool = (tool: PdfStudioTool) => {
    if (tool === 'scanner') {
      scannerReturnTool.current = activeTool === 'home' ? 'home' : 'pages';
      setActiveTool('pages');
      setStudioTab('pages');
      setScannerOpen(true);
      return;
    }
    setActiveTool(tool);
    if (tool === 'pages') { setStudioTab('pages'); return; }
    if (tool === 'recognition') { setStudioTab('recognition'); return; }
    setStudioTab('outputs');
    setOutputTools({ merge: tool === 'merge', split: tool === 'split', compression: tool === 'compression', stamp: tool === 'stamp' });
  };

  useEffect(() => {
    if (!shipmentReturnBundle) return;
    setActiveTool('pages');
    setStudioTab('pages');
  }, [shipmentReturnBundle]);
  const resetWorkspace = () => {
    sourcePdfs.current.clear();
    for (const url of thumbnailUrls.current.values()) URL.revokeObjectURL(url);
    thumbnailUrls.current.clear();
    setPageWindowStart(0);
    setDocuments([]);
    setPages([]);
    setStatus('محیط کار پاک شد. فایل‌های اصلی در دستگاه یا فضای ذخیره‌سازی تغییر نکردند.');
    setError('');
  };

  return (
    <main className="pdf-studio-page min-h-[100dvh] w-full bg-[var(--bg)] text-[var(--text)] p-0" dir="rtl">
      <div className="pdf-studio-app-body mx-auto w-full max-w-none space-y-4">
        <header className="pdf-studio-app-header sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 p-3 shadow-sm backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {activeTool !== 'home' ? (
                <button type="button" onClick={() => { setActiveTool('home'); setFileManagerOpen(false); }} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)]" aria-label="بازگشت به خانه ابزارها"><ChevronLeft size={19}/></button>
              ) : (
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-600 text-white shadow-sm"><FileText size={23}/></div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-lg font-black md:text-xl">{activeTool === 'home' ? 'PDF Studio' : activeToolMeta.label}</h1>
                <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{activeTool === 'home' ? 'مرکز ابزارهای اسناد و PDF' : activeToolMeta.description}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {activeTool === 'home' ? (
                <>
                  <Link to="/" className="rounded-xl border border-[var(--border)] px-3 py-2 text-[11px] font-bold">بازگشت به سامانه</Link>
                  <Link to="/file-manager" className="rounded-xl border border-[var(--border)] px-3 py-2 text-[11px] font-bold">فایل‌منیجر</Link>
                  <Link to="/office" className="rounded-xl border border-[var(--border)] px-3 py-2 text-[11px] font-bold">دبیرخانه</Link>
                </>
              ) : (
                <button type="button" onClick={() => { setActiveTool('home'); setFileManagerOpen(false); }} className="rounded-xl border border-[var(--border)] px-3 py-2 text-[11px] font-bold">همه ابزارها</button>
              )}
            </div>
          </div>
        </header>

        {activeTool === 'home' && (
          <section className="pdf-studio-home space-y-4">
            <div className="pdf-studio-hero overflow-hidden rounded-3xl border border-blue-500/25 bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 p-4 text-white shadow-lg md:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-2xl">
                  <div className="text-[10px] font-bold tracking-[0.18em] text-blue-200/80">DOCUMENT WORKSPACE</div>
                  <h2 className="mt-2 text-xl font-black md:text-2xl">همه ابزارهای PDF در یک محیط</h2>
                  <p className="mt-2 text-xs leading-6 text-blue-100/80">یک ابزار را انتخاب کن؛ همان ابزار در محیط کاری مستقل باز می‌شود. فایل‌ها و خروجی‌های آماده بین ابزارها حفظ می‌شوند.</p>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="min-w-[72px] rounded-xl border border-white/10 bg-white/10 px-2 py-2"><div className="text-lg font-black tabular-nums">{documents.length}</div><div className="text-[10px] text-blue-100/75">فایل</div></div>
                  <div className="min-w-[72px] rounded-xl border border-white/10 bg-white/10 px-2 py-2"><div className="text-lg font-black tabular-nums">{pages.length}</div><div className="text-[10px] text-blue-100/75">صفحه</div></div>
                  <div className="min-w-[72px] rounded-xl border border-white/10 bg-white/10 px-2 py-2"><div className="text-lg font-black tabular-nums">{readyOutputs.length}</div><div className="text-[10px] text-blue-100/75">خروجی</div></div>
                </div>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 sm:max-w-xl">
                <button type="button" onClick={() => { openStudioTool('pages'); setAddFileMenuOpen(true); }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-slate-900 hover:bg-blue-50"><Upload size={16}/> افزودن PDF یا تصویر <ChevronDown size={16}/></button>
                <button type="button" onClick={() => { openStudioTool('pages'); void openFileManager(); }} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/15"><Folder size={16}/> انتخاب از فایل‌منیجر</button>
              </div>

            </div>
            <div className="flex items-center justify-between gap-2 px-1">
              <div><h2 className="font-black">ابزارهای PDF Studio</h2><p className="mt-1 text-[11px] text-[var(--muted)]">برای ورود به هر قابلیت، کارت مربوط به آن را انتخاب کن.</p></div>
              <span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-[10px] text-[var(--muted)]">{studioTools.filter((tool) => tool.enabled).length} ابزار</span>
            </div>
            <div className="pdf-studio-tool-grid grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {studioTools.filter((tool) => tool.enabled).map((tool) => {
                const Icon = tool.icon;
                return (
                  <button key={tool.id} type="button" onClick={() => openStudioTool(tool.id)} className="pdf-studio-tool-card group flex min-h-36 flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-right shadow-sm transition hover:-translate-y-0.5 hover:border-blue-500/50 hover:shadow-md active:translate-y-0 md:min-h-40 md:p-4">
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className={"grid h-11 w-11 place-items-center rounded-2xl " + tool.iconClass}><Icon size={22}/></span>
                      <span className="rounded-full bg-[var(--surface-2)] px-2 py-1 text-[9px] font-bold text-[var(--muted)]">باز کردن</span>
                    </div>
                    <span className="mt-4 block text-xs font-black leading-5 md:text-sm">{tool.label}</span>
                    <span className="mt-1 block text-[10px] leading-5 text-[var(--muted)]">{tool.description}</span>
                  </button>
                );
              })}
            </div>
            {pages.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
                <button type="button" onClick={() => openQuickOutputPreset('shipPass')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-3 text-xs font-bold text-cyan-600"><Files size={16}/>ساخت PDF پاس کشتی</button>
                <button type="button" onClick={() => openQuickOutputPreset('standard')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 text-xs font-bold text-emerald-600"><ShieldCheck size={16}/>ساخت PDF استاندارد</button>
              </div>
            )}
          </section>
        )}

        {shipmentReturnBundle && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="min-w-0">
              <b className="text-sm">ویرایش سند ثبت محموله</b>
              <p className="mt-1 text-xs leading-5 text-[var(--muted)]">ترتیب، چرخش و حذف صفحات روی نسخه خروجی اعمال می‌شود؛ سایر اسناد موقت محموله نیز همراه این فایل حفظ می‌شوند.</p>
            </div>
            <button type="button" onClick={() => void returnEditedPdfToShipment()} disabled={busy || !pages.length} className="min-h-11 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white disabled:opacity-40">
              ذخیره تغییرات و بازگشت به ثبت محموله
            </button>
          </section>
        )}

        {activeTool !== 'home' && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className={"grid h-11 w-11 shrink-0 place-items-center rounded-2xl " + activeToolMeta.iconClass}><ActiveToolIcon size={22}/></span>
              <div className="min-w-0"><h2 className="font-black">{activeToolMeta.label}</h2><p className="mt-1 text-[10px] text-[var(--muted)]">{documents.length} فایل · {pages.length} صفحه · {readyOutputs.length} خروجی آماده</p></div>
            </div>
            <button type="button" onClick={() => { setActiveTool('home'); setFileManagerOpen(false); }} className="rounded-xl border border-[var(--border)] px-3 py-2 text-[11px] font-bold">بازگشت به ابزارها</button>
          </section>
        )}


        {activeTool !== 'home' && (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <button type="button" onClick={() => setAddFileMenuOpen((open) => !open)} disabled={busy}
                aria-haspopup="menu" aria-expanded={addFileMenuOpen}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white disabled:opacity-50">
                <Upload size={17}/> افزودن فایل یا تصویر <ChevronDown size={16}/>
              </button>
              {addFileMenuOpen && <div role="menu" className="absolute right-0 top-full z-30 mt-2 min-w-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-xl">
                <button type="button" role="menuitem" onClick={() => {
                  setAddFileMenuOpen(false);
                  inputRef.current?.click();
                }} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-sm font-bold hover:bg-[var(--surface-hover)]">
                  <FilePlus2 size={17}/> انتخاب فایل
                </button>
                <button type="button" role="menuitem" onClick={() => {
                  setAddFileMenuOpen(false);
                  scannerReturnTool.current = 'pages';
                  setScannerOpen(true);
                }} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-sm font-bold hover:bg-[var(--surface-hover)]">
                  <Camera size={17}/> اسکن سند
                </button>
              </div>}
            </div>
            <button type="button" onClick={() => void openFileManager()} disabled={busy || !organizationId} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] px-4 text-sm font-bold disabled:opacity-50">
              <Files size={17}/> فراخوانی از فایل‌منیجر
            </button>
            <span className="text-xs text-[var(--muted)]">{documents.length} فایل · {pages.length} صفحه · {formatSize(totalBytes)}</span>
            <div className="flex-1"/>
            <button type="button" onClick={resetWorkspace} disabled={busy || !documents.length} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border)] px-3 text-xs disabled:opacity-40"><Trash2 size={15}/> پاک‌سازی</button>
          </div>

          {activeTool === 'pages' &&           <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={removeSelected} disabled={busy || !selectedCount} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-500/30 px-3 text-xs text-red-400 disabled:opacity-40"><Minus size={15}/> حذف صفحات</button>
            <button type="button" onClick={rotateSelected} disabled={busy || !selectedCount} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs disabled:opacity-40"><RotateCw size={15}/> چرخش ۹۰ درجه</button>
            <button type="button" onClick={selectAll} disabled={busy || !pages.length} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border)] px-3 text-xs disabled:opacity-40"><Check size={14}/> انتخاب همه</button>
            <button type="button" onClick={clearSelection} disabled={busy || !selectedCount} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--border)] px-3 text-xs disabled:opacity-40"><X size={14}/> لغو انتخاب</button>
          </div>}
        </section>
        )}
        {fileManagerOpen && (
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-black">انتخاب از پوشه‌های فایل‌منیجر</h2><p className="mt-1 text-xs text-[var(--muted)]">پوشه‌ها را باز کنید و از چند پوشه فایل انتخاب کنید؛ انتخاب‌ها هنگام جابه‌جایی بین پوشه‌ها حفظ می‌شوند.</p></div>
              <button type="button" onClick={() => setFileManagerOpen(false)} className="rounded-lg border border-[var(--border)] p-2" aria-label="بستن"><X size={16}/></button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setFileManagerCurrentFolderId(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-bold">ریشه فایل‌منیجر</button>
              {fileManagerFolderPath.map((folder) => (
                <button key={folder.id} type="button" onClick={() => setFileManagerCurrentFolderId(folder.id)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">{folder.display_name}</button>
              ))}
              {currentFileManagerFolder?.parent_id && (
                <button type="button" onClick={() => setFileManagerCurrentFolderId(currentFileManagerFolder.parent_id)} className="mr-auto rounded-lg border border-[var(--border)] px-3 py-2 text-xs">بازگشت به پوشه بالاتر</button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {visibleFileManagerFolders.map((folder) => {
                const count = fileManagerRows.filter((row) => row.folder_id === folder.id).length;
                const nested = fileManagerFolders.some((item) => item.parent_id === folder.id);
                return (
                  <button key={folder.id} type="button" onClick={() => setFileManagerCurrentFolderId(folder.id)} className="flex min-h-16 items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2 text-right">
                    <Folder size={20} className="shrink-0 text-blue-400"/>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold">{folder.display_name}</span>
                      <span className="mt-1 block text-[10px] text-[var(--muted)]">{count} فایل {nested ? '· زیرپوشه دارد' : ''}</span>
                    </span>
                    <ChevronLeft size={15} className="shrink-0 text-[var(--muted)]"/>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input value={fileManagerSearch} onChange={(event) => setFileManagerSearch(event.target.value)} placeholder="جست‌وجوی اختیاری در فایل‌های این پوشه…" className="min-h-10 min-w-[12rem] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"/>
              <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <input type="checkbox" checked={fileManagerSearchAll} onChange={(event) => setFileManagerSearchAll(event.target.checked)} className="h-4 w-4"/>
                جست‌وجو در همه پوشه‌ها
              </label>
            </div>
            {fileManagerLoading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-[var(--muted)]"><Loader2 className="animate-spin" size={17}/> در حال دریافت فایل‌ها…</div>
            ) : (
              <div className="mt-3 max-h-[38dvh] space-y-1 overflow-y-auto overscroll-contain">
                {visibleFileManagerRows.map((row) => (
                  <label key={row.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-[var(--border)] p-2 text-xs">
                    <input type="checkbox" checked={selectedFileManagerIds.has(row.id)} onChange={() => toggleFileManagerSelection(row.id)} className="h-4 w-4"/>
                    <FileText size={16} className="shrink-0 text-blue-400"/>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{row.original_name}</span>
                      <span className="mt-1 block truncate text-[10px] text-[var(--muted)]">{fileManagerFolders.find((folder) => folder.id === row.folder_id)?.display_name || 'پوشه'} · {formatSize(Number(row.size_bytes) || 0)}</span>
                    </span>
                    <span className="text-[10px] text-[var(--muted)]">{row.mime_type}</span>
                  </label>
                ))}
                {!visibleFileManagerFolders.length && !visibleFileManagerRows.length && <p className="py-5 text-center text-xs text-[var(--muted)]">در این پوشه فایل یا زیرپوشه‌ای نیست.</p>}
                {fileManagerSearchAll && fileManagerSearch && visibleFileManagerRows.length > 0 && <p className="px-2 py-1 text-[10px] text-[var(--muted)]">نمایش نتیجه از پوشه‌های مختلف؛ پوشه مبدأ کنار هر فایل آمده است.</p>}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <span className="text-xs text-[var(--muted)]">{selectedFileManagerIds.size} فایل از پوشه‌های مختلف انتخاب شده</span>
              <button type="button" onClick={() => void loadSelectedFromFileManager()} disabled={busy || fileManagerLoading || !selectedFileManagerIds.size} className="rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40">افزودن فایل‌های انتخاب‌شده</button>
            </div>
          </section>
        )}

        {activeTool !== 'home' && activeTool !== 'recognition' && (studioTab === 'pages' || studioTab === 'outputs') && (
        <section className="grid gap-4">
          {studioTab === 'pages' && <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-black">ترتیب صفحات</h2><p className="mt-1 text-xs text-[var(--muted)]">برای تغییر ترتیب، صفحه را بکشید یا از فلش‌های بالا و پایین استفاده کنید.</p></div>
              {busy && <span className="inline-flex items-center gap-2 text-xs text-blue-400"><Loader2 className="animate-spin" size={16}/> در حال پردازش…</span>}
            </div>
            {pages.length ? (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted)]">نمایش صفحات {pageWindowStart + 1} تا {Math.min(pages.length, pageWindowStart + PAGE_PREVIEW_WINDOW_SIZE)} از {pages.length}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setPageWindowStart((start) => Math.max(0, start - PAGE_PREVIEW_WINDOW_SIZE))} disabled={pageWindowStart === 0 || busy} className="min-h-9 rounded-lg border border-[var(--border)] px-3 text-xs disabled:opacity-40">۲۴ صفحه قبلی</button>
                    <button type="button" onClick={() => setPageWindowStart((start) => Math.min(Math.floor((pages.length - 1) / PAGE_PREVIEW_WINDOW_SIZE) * PAGE_PREVIEW_WINDOW_SIZE, start + PAGE_PREVIEW_WINDOW_SIZE))} disabled={pageWindowStart + PAGE_PREVIEW_WINDOW_SIZE >= pages.length || busy} className="min-h-9 rounded-lg border border-[var(--border)] px-3 text-xs disabled:opacity-40">۲۴ صفحه بعدی</button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                {visiblePages.map((page, visibleIndex) => {
                  const index = pageWindowStart + visibleIndex;
                  const source = documents.find((document) => document.id === page.documentId);
                  return (
                    <article key={page.id} draggable={!busy} onDragStart={(event) => event.dataTransfer.setData('text/page-index', String(index))} onDragOver={(event) => event.preventDefault()} onDrop={(event) => onDropPage(event, index)}
                      className={'group overflow-hidden rounded-xl border p-2 transition ' + (page.selected ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/30' : 'border-[var(--border)] bg-[var(--surface-2)]')}>
                      <button type="button" onClick={() => toggleSelection(page.id)} className="block w-full text-right" aria-pressed={page.selected}>
                        <div className="relative flex h-40 items-center justify-center overflow-hidden rounded-lg bg-white">
                          {page.thumbnail ? <img src={page.thumbnail} alt={'پیش‌نمایش صفحه ' + (page.pageIndex + 1)} className="max-h-full max-w-full object-contain transition" style={{ transform: 'rotate(' + page.rotation + 'deg)' }}/> : <span className="px-3 text-center text-xs text-slate-500">{source && source.file.size >= LARGE_PDF_NO_AUTO_PREVIEW_BYTES ? 'پیش‌نمایش خودکار برای حفظ حافظه خاموش است؛ صفحه قابل انتخاب و ویرایش است.' : 'در حال آماده‌سازی پیش‌نمایش…'}</span>}
                          <span className="absolute bottom-1 left-1 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] text-white">صفحه اصلی {page.pageIndex + 1}</span>
                          {page.selected && <span className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-blue-600 text-white"><Check size={14}/></span>}
                        </div>
                        <div className="mt-2 truncate text-xs font-bold">{source?.file.name || 'PDF'}</div>
                      </button>
                      <input value={page.label} onChange={(event) => updatePage(page.id, { label: event.target.value })} aria-label="نام پیشنهادی صفحه" className="mt-2 min-h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[11px]" placeholder="نام سند این صفحه"/>
                      <div className="mt-2 flex items-center justify-between gap-1">
                        <span className="text-[10px] text-[var(--muted)]">ترتیب خروجی: {index + 1}</span>
                        <div className="flex gap-1">
                          <button type="button" title="بالا" onClick={() => movePage(index, -1)} disabled={busy || index === 0} className="rounded-md border border-[var(--border)] p-1 disabled:opacity-30"><ArrowUp size={13}/></button>
                          <button type="button" title="پایین" onClick={() => movePage(index, 1)} disabled={busy || index === pages.length - 1} className="rounded-md border border-[var(--border)] p-1 disabled:opacity-30"><ArrowDown size={13}/></button>
                        </div>
                      </div>
                    </article>
                  );
                })}
                </div>
              </>
            ) : (
              <div className="grid min-h-72 place-items-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-6 text-center">
                <div className="space-y-3">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-blue-500/10 text-blue-400"><FilePlus2 size={26}/></div>
                  <div className="font-bold">فایل PDF را به این محیط اضافه کنید</div>
                  <p className="max-w-sm text-xs leading-6 text-[var(--muted)]">می‌توانید PDF و تصویرهای کالا یا لیبل را بارگذاری کنید، یا چند فایل را در چند نوبت از فایل‌منیجر فراخوانی کنید.</p>
                  <button type="button" onClick={() => inputRef.current?.click()} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white">انتخاب فایل</button>
                </div>
              </div>
            )}
          </div>}

          {studioTab === 'outputs' && (
            <>
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
                <div className="flex items-center gap-3">
                  <span className={"grid h-10 w-10 place-items-center rounded-xl " + activeToolMeta.iconClass}><ActiveToolIcon size={20}/></span>
                  <div><h2 className="text-sm font-black">{activeToolMeta.label}</h2><p className="mt-1 text-[11px] text-[var(--muted)]">این ابزار در محیط مستقل اجرا می‌شود؛ برای تغییر قابلیت به خانهٔ ابزارها برگرد.</p></div>
                </div>
              </section>

              {activeTool === 'text' && pdfToolkitEnabled && (
                <section className="rounded-2xl border border-emerald-500/25 bg-[var(--surface)] p-3 md:p-4">
                  <div className="flex items-start gap-3">
                    <div className="rounded-xl bg-emerald-500/10 p-2 text-emerald-500"><FileDown size={20}/></div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-black">استخراج متن PDF و ساخت TXT</h3>
                      <p className="mt-1 text-xs leading-5 text-[var(--muted)]">متن قابل انتخاب را از همه صفحات استخراج کن؛ در حالت OCR، صفحات اسکن‌شده نیز با زبان فارسی و انگلیسی خوانده می‌شوند. فایل اصلی تغییری نمی‌کند. اگر صفحه‌ای انتخاب شده باشد، فقط همان صفحات استخراج می‌شوند.</p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button type="button" onClick={() => void extractPdfText(false)} disabled={busy || !pages.length} className="min-h-11 rounded-xl border border-[var(--border)] px-3 py-2 text-xs font-bold disabled:opacity-40">استخراج متن قابل انتخاب PDF</button>
                    <button type="button" onClick={() => void extractPdfText(true)} disabled={busy || !pages.length} className="min-h-11 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">استخراج TXT همراه OCR اسکن‌ها</button>
                  </div>
                  {recognitionProgress && <p className="mt-2 text-xs text-[var(--muted)]">{recognitionProgress}</p>}
                </section>
              )}

              {readyOutputs.length > 0 && (
                <section className="rounded-2xl border border-blue-500/30 bg-[var(--surface)] p-3 md:p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-black">فایل‌های آماده دانلود</h2>
                      <p className="mt-1 text-[11px] text-[var(--muted)]">فایل‌ها خودکار باز یا دانلود نمی‌شوند. دانلود هر خروجی را جداگانه بزن؛ فایل‌های ورودی و تنظیمات باقی می‌مانند.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-blue-400">{readyOutputs.length} خروجی</span>
                      {pdfToolkitEnabled && <button type="button" onClick={() => void openSaveFolderPicker(readyOutputs.map((item) => item.id))} disabled={saveFolderLoading || saveFolderSaving} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/30 px-3 text-[11px] font-bold text-emerald-500 disabled:opacity-40"><Save size={14}/> ذخیره همه در پوشه دلخواه</button>}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {readyOutputs.map((output) => (
                      <div key={output.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] p-3">
                        <FileText size={18} className="shrink-0 text-blue-400"/>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold">{output.name}</div>
                          <div className="mt-1 text-[10px] leading-5 text-[var(--muted)]">{output.description} · {formatSize(output.size)}</div>
                          <div className="mt-1 text-[10px] text-[var(--muted)]">{output.downloadedAt ? 'دانلود قبلی ثبت شد؛ امکان دانلود دوباره وجود دارد.' : 'هنوز دانلود نشده است.'}</div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" onClick={() => downloadReadyOutput(output)} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white">
                            <FileText size={14}/>{output.downloadedAt ? 'دانلود دوباره' : 'دانلود'}
                          </button>
                          {pdfToolkitEnabled && <button type="button" onClick={() => void openSaveFolderPicker([output.id])} disabled={saveFolderLoading || saveFolderSaving} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-emerald-500/30 px-2.5 text-xs font-bold text-emerald-500 disabled:opacity-40">
                            <Save size={14}/>ذخیره در پوشه
                          </button>}
                          <button type="button" onClick={() => void transferReadyOutput(output, 'file-manager')} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-bold">
                            <Folder size={14}/>فایل‌منیجر
                          </button>
                          <button type="button" onClick={() => void transferReadyOutput(output, 'chat')} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-bold">
                            <MessageCircle size={14}/>چت
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <aside className="grid gap-3 md:grid-cols-2">
                {activeTool === 'merge' && outputTools.merge && (
                  <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <h3 className="mb-2 font-black">ادغام و استخراج صفحات</h3>
                    <p className="text-[11px] leading-5 text-[var(--muted)]">صفحات را با ترتیب فعلی به یک PDF تبدیل کن. برای استخراج فقط صفحات انتخاب‌شده، ابتدا آن‌ها را در تب صفحات انتخاب کن.</p>
                    <div className="mt-3 grid grid-cols-1 gap-2">
                      <button type="button" onClick={() => void exportMerged(false)} disabled={busy || !pages.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white disabled:opacity-40">
                        <Files size={15}/> ادغام همه صفحات ({pages.length})
                      </button>
                      <button type="button" onClick={() => void exportMerged(true)} disabled={busy || !selectedCount} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border)] px-3 text-xs disabled:opacity-40">
                        <Scissors size={15}/> استخراج صفحات انتخابی ({selectedCount})
                      </button>
                    </div>
                  </section>
                )}

                {activeTool === 'split' && outputTools.split && (
                  <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <h3 className="mb-3 font-black">ساخت بسته اسناد یا تفکیک صفحات</h3>
                    <label className="block text-xs text-[var(--muted)]">قالب تفکیک</label>
                    <select value={outputPreset} onChange={(event) => applyOutputPreset(event.target.value as 'custom' | 'shipPass' | 'guarantee' | 'standard')} className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm">
                      <option value="custom">تفکیک دلخواه</option>
                      <option value="shipPass">پاس کشتی · یک PDF واحد</option>
                      <option value="guarantee">درخواست ضمانتنامه</option>
                      <option value="standard">مدارک استاندارد - حداکثر ۲ مگابایت</option>
                    </select>
                    <label className="mt-3 block text-xs text-[var(--muted)]">نام مجموعه خروجی</label>
                    <input value={packageName} onChange={(event) => setPackageName(event.target.value)} className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"/>
                    {outputPreset === 'standard' ? (
                      <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-2 text-[11px] leading-5 text-[var(--muted)]">
                        همه صفحات در یک PDF استاندارد قرار می‌گیرند. سقف ۲ مگابایت است؛ فشرده‌سازی تصویری فقط در صورت نیاز اجرا می‌شود و ممکن است متن قابل جست‌وجو، فرم‌ها و لینک‌ها را حذف کند.
                      </div>
                    ) : (
                      <>
                        <div className="mt-3 space-y-2">
                          {splitRows.map((row, index) => (
                            <div key={row.id} className="rounded-xl border border-[var(--border)] p-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-[var(--muted)]">{index + 1}.</span>
                                <input value={row.name} onChange={(event) => setSplitRows((previous) => previous.map((item) => item.id === row.id ? { ...item, name: event.target.value } : item))} className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-xs" placeholder="نام فایل PDF"/>
                                <button type="button" onClick={() => setSplitRows((previous) => previous.filter((item) => item.id !== row.id))} disabled={splitRows.length <= 1} className="rounded-lg border border-red-500/30 p-2 text-red-400 disabled:opacity-30" aria-label="حذف خروجی"><Trash2 size={13}/></button>
                              </div>
                              <label className="mt-2 block text-[10px] text-[var(--muted)]">شماره صفحه‌ها؛ نمونه: 1-2 یا 1,5 یا 1-2,5</label>
                              <input value={row.pageExpression} onChange={(event) => setSplitRows((previous) => previous.map((item) => item.id === row.id ? { ...item, pageExpression: event.target.value } : item))} dir="ltr" placeholder="1-2,5" className="mt-1 min-h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-sm"/>
                            </div>
                          ))}
                        </div>
                        <button type="button" onClick={() => setSplitRows((previous) => [...previous, { id: crypto.randomUUID(), name: 'سند جدید', pageExpression: '' }])} className="mt-2 w-full rounded-xl border border-[var(--border)] px-3 py-2 text-xs">افزودن بخش تفکیک</button>
                      </>
                    )}
                    <button type="button" onClick={() => void splitPdf()} disabled={busy || !pages.length || !packageName.trim()} className="mt-3 w-full rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-bold text-white disabled:opacity-40">
                      <Scissors className="ml-1 inline" size={15}/>{outputPreset === 'standard' ? 'ساخت PDF استاندارد' : outputPreset === 'shipPass' ? 'ساخت یک PDF برای پاس کشتی' : 'ساخت PDFهای جداگانه'}
                    </button>
                    <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">در قالب پاس کشتی، صفحات قبض انبار رو و پشت و مانیفست در یک PDF ادغام می‌شوند. در قالب دلخواه و ضمانتنامه، هر ردیف همچنان یک PDF مستقل است. فایل ورودی دست‌نخورده می‌ماند.</p>
                  </section>
                )}

                {activeTool === 'stamp' && outputTools.stamp && (
                  <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <h3 className="mb-3 font-black">مهر، امضا و متن</h3>
                    <label className="block text-xs text-[var(--muted)]">متن فارسی یا انگلیسی</label>
                    <input value={selectedText} onChange={(event) => setSelectedText(event.target.value)} placeholder="مثلاً رونوشت برابر اصل است" className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"/>
                    <button type="button" onClick={() => void addTextStamp()} disabled={busy || !pages.length} className="mt-2 w-full rounded-xl border border-[var(--border)] px-3 py-2.5 text-xs font-bold disabled:opacity-40"><Stamp className="ml-1 inline" size={15}/> درج متن روی صفحه</button>
                    <input ref={imageRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(event) => void addImageStamp(event.currentTarget.files?.[0])}/>
                    <button type="button" onClick={() => imageRef.current?.click()} disabled={busy || !pages.length} className="mt-2 w-full rounded-xl border border-[var(--border)] px-3 py-2.5 text-xs disabled:opacity-40"><FileImage className="ml-1 inline" size={15}/> افزودن تصویر مهر یا امضا</button>
                    <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">متن فارسی در این ابزار به‌شکل تصویر روی PDF قرار می‌گیرد؛ قابل جست‌وجو و ویرایش متنی نیست.</p>
                  </section>
                )}

                {activeTool === 'compression' && outputTools.compression && (
                  <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-black">فشرده‌سازی هوشمند پیشرفته</h3>
                      <span className="text-[10px] text-emerald-500">پیش‌فرض: حفظ خوانایی اعداد</span>
                    </div>
                    <label className="mt-3 block text-xs text-[var(--muted)]">روش فشرده‌سازی</label>
                    <select value={compressionSettings.mode} onChange={(event) => { setCompressionSettings((old) => ({ ...old, mode: event.target.value as CompressionSettings['mode'] })); setCompressionEstimate(null); }} className="mt-1 min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm">
                      <option value="smart">هوشمند ترکیبی؛ متن حفظ شود، اسکن‌ها فشرده شوند</option>
                      <option value="preserve">ساختاری؛ حفظ کامل متن و صفحات</option>
                      <option value="raster">فشرده‌سازی تصویری کامل همه صفحات</option>
                    </select>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-[var(--muted)]">کیفیت تصویر: {Math.round(compressionSettings.quality * 100)}٪</label>
                        <input type="range" min="0.65" max="0.98" step="0.01" value={compressionSettings.quality} onChange={(event) => { setCompressionSettings((old) => ({ ...old, quality: Number(event.target.value) })); setCompressionEstimate(null); }} className="mt-2 w-full"/>
                      </div>
                      <div>
                        <label className="block text-xs text-[var(--muted)]">وضوح: {compressionSettings.dpi} DPI</label>
                        <input type="range" min="120" max="300" step="15" value={compressionSettings.dpi} onChange={(event) => { setCompressionSettings((old) => ({ ...old, dpi: Number(event.target.value) })); setCompressionEstimate(null); }} className="mt-2 w-full"/>
                      </div>
                    </div>
                    <label className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]">
                      <input type="checkbox" checked={compressionSettings.grayscale} onChange={(event) => { setCompressionSettings((old) => ({ ...old, grayscale: event.target.checked })); setCompressionEstimate(null); }} className="h-4 w-4"/>
                      تبدیل صفحات تصویری به سیاه‌وسفید (برای متن؛ عکس و لیبل رنگی را خاموش بگذارید)
                    </label>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <input value={compressionProfileName} onChange={(event) => setCompressionProfileName(event.target.value)} placeholder="نام تنظیمات؛ مثلا اسکن خوانا" className="min-h-9 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-xs"/>
                      <button type="button" onClick={saveCompressionProfile} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-bold">ذخیره تنظیمات</button>
                    </div>
                    <select defaultValue="" onChange={(event) => applyCompressionProfile(event.target.value)} className="mt-2 min-h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 text-xs">
                      <option value="">بازیابی تنظیمات ذخیره‌شده…</option>
                      {compressionProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                    </select>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => void estimateCompression()} disabled={busy || compressionEstimating || !compressionItems.length} className="min-h-10 rounded-xl border border-[var(--border)] px-2 py-2 text-xs font-bold disabled:opacity-40">
                        {compressionEstimating ? 'در حال برآورد…' : 'برآورد حجم قبل از پردازش'}
                      </button>
                      <button type="button" onClick={() => void compressActivePdf()} disabled={busy || !compressionItems.length} className="min-h-10 rounded-xl bg-blue-600 px-2 py-2 text-xs font-bold text-white disabled:opacity-40">
                        {busy ? 'در حال فشرده‌سازی…' : 'ساخت PDF فشرده'}
                      </button>
                    </div>
                    {compressionEstimate && (
                      <div className="mt-3 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3">
                        <div className="text-xs font-bold">حجم تخمینی فایل PDF</div>
                        <div className="mt-1 text-lg font-black tabular-nums">{formatSize(compressionEstimate.expected)}</div>
                        <div className="mt-1 text-[11px] text-[var(--muted)]">بازه احتمالی: {formatSize(compressionEstimate.low)} تا {formatSize(compressionEstimate.high)}</div>
                        <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-[var(--muted)]">
                          <span>{compressionEstimate.preservedPages} صفحه متن‌محور حفظ‌شونده</span>
                          <span>{compressionEstimate.rasterizedPages} صفحه تصویری</span>
                          <span>نمونه‌گیری از {compressionEstimate.sampledPages} صفحه</span>
                        </div>
                        <p className="mt-2 text-[10px] leading-4 text-[var(--muted)]">این برآورد تقریبی است؛ پس از ساخت PDF، حجم واقعی در فایل‌های آماده دانلود نشان داده می‌شود.</p>
                      </div>
                    )}
                    <p className="mt-3 text-[11px] leading-5 text-[var(--muted)]">خروجی فشرده یک PDF مستقل است. فایل ورودی، ترتیب صفحات، انتخاب‌ها و پروفایل‌های ذخیره‌شده پس از آماده‌سازی و دانلود پاک نمی‌شوند.</p>
                  </section>
                )}

                {false && !Object.values(outputTools).some(Boolean) && (
                  <section className="grid min-h-40 place-items-center rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-5 text-center md:col-span-2">
                    <div>
                      <div className="font-bold">هنوز ابزاری فعال نیست</div>
                      <p className="mt-1 text-xs leading-6 text-[var(--muted)]">از گزینه‌های بالا فقط عملیات موردنیازت را فعال کن. فایل‌های ورودی و صفحات تا وقتی خودت پاک‌سازی نکنی در محیط باقی می‌مانند.</p>
                    </div>
                  </section>
                )}
              </aside>
            </>
          )}
        </section>
        )}

        {activeTool === 'recognition' && canOpenRecognition && (
          <section className="space-y-3">
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-black">آزمایشگاه تشخیص اسناد</h2>
                  <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--muted)]">یک نمونه واقعی از نوع سند بده، نوع آن را مشخص کن و تحلیل را اجرا کن. سیستم متن، واژه‌های شاخص، الگوی اعداد و محل قرارگیری عبارت‌ها را یاد می‌گیرد تا نمونه‌های بعدی را بهتر بشناسد.</p>
                </div>
                <span className="rounded-lg border border-emerald-500/30 px-2 py-1 text-[10px] text-emerald-500">ویژه الگوهای سازمان</span>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <label className="block text-xs font-bold">فایل نمونه PDF یا تصویر</label>
                  <input ref={sampleInputRef} type="file" accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg" onChange={(event) => setSampleFile(event.currentTarget.files?.[0] || null)} className="block min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs file:ml-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-white"/>
                  <div className="text-[11px] text-[var(--muted)]">{sampleFile ? sampleFile.name + ' · ' + formatSize(sampleFile.size) : 'نمونه را فقط برای تحلیل انتخاب کن؛ فایل اصلی به سرور ارسال نمی‌شود.'}</div>
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold">نوع سندی که این نمونه نشان می‌دهد</label>
                  <select value={sampleDocumentType} onChange={(event) => {
                    const nextType = event.target.value;
                    const nextFields = RECOGNITION_DOC_TYPES.find(item => item.value === nextType)?.fields || [];
                    setSampleDocumentType(nextType);
                    setSampleMapField(nextFields[0] || '');
                    setSampleFieldMappings([]);
                  }} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm">
                    {RECOGNITION_DOC_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                  <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3">
                    <label className="block text-xs font-bold">فیلد اختصاصی برای این نوع سند</label>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input value={newRecognitionFieldLabel} onChange={event=>setNewRecognitionFieldLabel(event.target.value)} maxLength={100} placeholder="مثلاً شماره کوتاژ داخلی یا شماره پلمب" className="min-h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"/>
                      <button type="button" onClick={()=>void createCustomRecognitionField()} disabled={customFieldSaving||!newRecognitionFieldLabel.trim()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">{customFieldSaving?'در حال ذخیره…':'افزودن فیلد'}</button>
                    </div>
                    <p className="mt-1 text-[10px] leading-5 text-[var(--muted)]">فیلد جدید برای سازمان و همین نوع سند ذخیره می‌شود و در نقشه‌گذاری نمونه‌های بعدی هم در دسترس خواهد بود.</p>
                  </div>
                  <label className="block text-xs font-bold">اطلاعاتی که باید حتماً پوشانده شوند</label>
                  <input value={sampleMaskTerms} onChange={(event) => setSampleMaskTerms(event.target.value)} placeholder="نام شخص، شرکت، مبلغ یا شناسه اختصاصی را با ویرگول جدا کن" className="min-h-10 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm"/>
                  <p className="text-[10px] leading-5 text-emerald-600">پوشاندن اجباری است؛ اعداد چندرقمی، تلفن، ایمیل و تاریخ‌ها نیز خودکار حذف می‌شوند. نام فایل اصلی و نام دلخواه نمونه ذخیره نمی‌شود.</p>
                  <label className="mt-2 flex items-start gap-2 rounded-lg border border-emerald-600/30 bg-emerald-600/5 p-2 text-[10px] leading-5">
                    <input type="checkbox" checked={sampleMaskingReviewed} onChange={event => setSampleMaskingReviewed(event.target.checked)} className="mt-1"/>
                    <span>پیش‌نمایش نمونه را بررسی کرده‌ام و مطمئنم نام اشخاص/شرکت‌ها، مبالغ و شناسه‌های اختصاصی پوشانده شده‌اند.</span>
                  </label>
                </div>
              </div>
              <section className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="font-bold text-xs">اتصال فیلد به صفحه و محل آن در نمونه</div>
                <p className="mt-1 text-[10px] leading-5 text-[var(--muted)]">فیلد را انتخاب کن و روی پیش‌نمایش، دور مقدار موردنظر کادر بکش. با انگشت هم می‌توانی کادر را رسم کنی؛ مختصات به‌صورت خودکار ذخیره می‌شود.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-[10px]">فیلد
                    <select value={sampleMapField} onChange={event => setSampleMapField(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs">
                      {recognitionFieldOptions.map(key => <option key={key} value={key}>{recognitionFieldLabel(key)}</option>)}
                    </select>
                  </label>
                  <label className="text-[10px]">شماره صفحه
                    <input type="number" min="1" max="100" value={sampleMapPage} onChange={event => setSampleMapPage(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs" />
                  </label>
                </div>
                <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border)] bg-slate-200 p-2">
                  {samplePreviewLoading ? <div className="py-12 text-center text-xs text-slate-600">در حال آماده‌سازی پیش‌نمایش صفحه…</div> :
                    samplePreviewUrl ? <div className="relative mx-auto w-full max-w-3xl select-none" style={{ touchAction: 'none' }}
                      onPointerDown={event => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
                        const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
                        sampleSelectionStart.current = { x, y };
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setSampleSelection({ x, y, width: 0, height: 0 });
                      }}
                      onPointerMove={event => {
                        if (!sampleSelectionStart.current) return;
                        const rect = event.currentTarget.getBoundingClientRect();
                        const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
                        const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
                        const start = sampleSelectionStart.current;
                        setSampleSelection({ x: Math.min(start.x, x), y: Math.min(start.y, y), width: Math.abs(x - start.x), height: Math.abs(y - start.y) });
                      }}
                      onPointerUp={() => { sampleSelectionStart.current = null; }}
                      onPointerCancel={() => { sampleSelectionStart.current = null; }}
                      onLostPointerCapture={() => { sampleSelectionStart.current = null; }}>
                      <img src={samplePreviewUrl} alt="پیش‌نمایش صفحه نمونه برای انتخاب محدوده فیلد" className="block h-auto w-full rounded bg-white shadow" draggable={false}/>
                      {sampleSelection && <div className="pointer-events-none absolute border-2 border-red-500 bg-red-500/15" style={{ left: (sampleSelection.x * 100) + '%', top: (sampleSelection.y * 100) + '%', width: (sampleSelection.width * 100) + '%', height: (sampleSelection.height * 100) + '%' }}/>}
                    </div> : <div className="py-10 text-center text-xs text-slate-600">برای مشاهده پیش‌نمایش، ابتدا فایل نمونه را انتخاب کن.</div>}
                </div>
                <div className="mt-2 text-[10px] text-[var(--muted)]">{sampleSelection ? 'کادر انتخاب شد؛ فیلد را می‌توانی به نقشه اضافه کنی.' : 'با کشیدن انگشت یا ماوس، دور مقدار فیلد کادر بکش.'}</div>
                <button type="button" onClick={addSampleFieldMapping} disabled={!sampleFile || !sampleSelection || trainingBusy} className="mt-3 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">افزودن محدوده انتخاب‌شده</button>
                {sampleFieldMappings.length>0&&<div className="mt-3 space-y-1">
                  {sampleFieldMappings.map(mapping=><div key={mapping.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-[10px]">
                    <span>{recognitionFieldLabel(mapping.field_key)} · صفحه {mapping.page_number} · X {Math.round(mapping.x*100)}% / Y {Math.round(mapping.y*100)}% · {Math.round(mapping.width*100)}×{Math.round(mapping.height*100)}%</span>
                    <button type="button" onClick={()=>setSampleFieldMappings(previous=>previous.filter(item=>item.id!==mapping.id))} className="rounded-md border border-red-500/30 px-2 py-1 text-red-500">حذف نقشه</button>
                  </div>)}
                </div>}
              </section>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void analyzeAndSaveSample()} disabled={!sampleFile || trainingBusy || busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white disabled:opacity-40">
                  {trainingBusy ? <Loader2 className="animate-spin" size={15}/> : <Sparkles size={15}/>}
                  تحلیل و ذخیره الگوی تشخیص
                </button>
                {trainingProgress && <span className="text-xs text-[var(--muted)]">{trainingProgress}</span>}
              </div>
              <p className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-[11px] leading-5 text-[var(--muted)]">
                فایل نمونه روی دستگاه پردازش می‌شود. اگر PDF اسکن‌شده باشد، OCR فارسی و انگلیسی در مرورگر اجرا می‌شود؛ فقط ویژگی‌های استخراج‌شده و مختصات نسبی کلمات در فضای خصوصی سازمان ذخیره می‌شوند، نه خود PDF و نه تصویر صفحات.
              </p>
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-black">الگوهای ثبت‌شده</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">{recognitionSamples.length} نمونه در کتابخانه تشخیص این سازمان</p>
                </div>
                <button type="button" onClick={() => void loadRecognitionSamples()} disabled={recognitionLoading} className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">به‌روزرسانی</button>
              </div>
              {recognitionLoading ? (
                <div className="py-5 text-center text-xs text-[var(--muted)]"><Loader2 className="ml-2 inline animate-spin" size={15}/> در حال دریافت الگوها…</div>
              ) : recognitionSamples.length ? (
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {recognitionSamples.map((sample) => (
                    <div key={sample.id} className="flex items-center gap-2 rounded-xl border border-[var(--border)] p-3">
                      <FileText size={18} className="shrink-0 text-blue-400"/>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{RECOGNITION_DOC_TYPES.find(item=>item.value===sample.document_type)?.label||sample.document_type}</div>
                        <div className="mt-1 truncate text-[10px] text-[var(--muted)]">{sample.sample_name} · {sample.page_count} صفحه · {(sample.field_mappings||[]).length} نقشه فیلد · {sample.masking_applied?'ناشناس‌سازی‌شده':'نمونه قدیمی، وضعیت پوشاندن نامشخص'}</div>
                      </div>
                      <button type="button" onClick={() => void deleteRecognitionSample(sample)} disabled={recognitionLoading || trainingBusy} className="rounded-lg border border-red-500/30 px-2 py-2 text-[10px] text-red-400">حذف</button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-xs text-[var(--muted)]">هنوز نمونه‌ای ذخیره نشده است. با یک نمونه از قبض انبار، اظهارنامه یا مانیفست شروع کن.</p>
              )}
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="text-xs font-bold">پوشش آموزش به تفکیک نوع سند</div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {RECOGNITION_DOC_TYPES.map(type=>{
                    const samplesForType=recognitionSamples.filter(sample=>sample.document_type===type.value);
                    const mappedFields=new Set(samplesForType.flatMap(sample=>(sample.field_mappings||[]).map(mapping=>mapping.field_key)));
                    return <div key={type.value} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 text-[10px]">
                      <div className="font-bold">{type.label}</div>
                      <div className="mt-1 text-[var(--muted)]">{samplesForType.length} نمونه · {mappedFields.size} فیلد پوشش‌داده‌شده از {type.fields.length}</div>
                    </div>;
                  })}
                </div>
              </div>
              {recognitionProviderUsage.length>0&&<div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <div className="text-xs font-bold">ارائه‌دهنده استفاده‌شده برای اسناد</div>
                <p className="mt-1 text-[10px] text-[var(--muted)]">این اطلاعات فقط از سوابق استخراج ثبت‌شده خوانده می‌شود و ارائه‌دهنده را تغییر نمی‌دهد.</p>
                <div className="mt-2 grid gap-1 sm:grid-cols-2">
                  {recognitionProviderUsage.map((usage,index)=><div key={usage.document_id+'-'+usage.provider+'-'+index} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-[10px]">
                    سند {usage.document_id ? `${usage.document_id.slice(0,12)}…` : 'بدون شناسه سند'} · <b>{usage.provider}</b> · {usage.evidence_fields} فیلد
                  </div>)}
                </div>
              </div>}
            </section>

            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 md:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-black">تشخیص فایل‌های فعلی</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">برچسب‌های صفحات فعلی را با نمونه‌های ذخیره‌شده تطبیق بده.</p>
                </div>
                <span className="text-xs text-[var(--muted)]">{pages.length} صفحه در محیط کار</span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <button type="button" onClick={() => void runWorkspaceRecognition(false)} disabled={busy || !pages.length || !recognitionSamples.length} className="min-h-11 rounded-xl border border-[var(--border)] px-3 py-2 text-xs font-bold disabled:opacity-40">تشخیص بر اساس متن PDF</button>
                <button type="button" onClick={() => void runWorkspaceRecognition(true)} disabled={busy || !pages.length || !recognitionSamples.length} className="min-h-11 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">تشخیص اسکن‌ها با OCR</button>
              </div>
              {recognitionProgress && <p className="mt-2 text-xs text-[var(--muted)]">{recognitionProgress}</p>}
              <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">تشخیص متن PDF سریع‌تر است. OCR برای صفحات اسکن‌شده زمان بیشتری می‌گیرد و فقط با زدن دکمه جداگانه اجرا می‌شود تا روی سرعت کار روزمره اثر نگذارد.</p>
            </section>
          </section>
        )}

        {saveFolderOpen && (
          <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="ذخیره خروجی در پوشه فایل‌منیجر">
            <section className="w-full max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-black">انتخاب پوشه ذخیره‌سازی</h3>
                  <p className="mt-1 text-xs text-[var(--muted)]">{saveOutputIds.length} خروجی انتخاب شده · ذخیره در D1 و آرشیو تلگرام</p>
                </div>
                <button type="button" onClick={() => setSaveFolderOpen(false)} disabled={saveFolderSaving} className="rounded-lg border border-[var(--border)] p-2 disabled:opacity-40" aria-label="بستن"><X size={16}/></button>
              </div>
              {saveFolderLoading ? <p className="py-6 text-center text-sm text-[var(--muted)]">در حال دریافت پوشه‌ها…</p> : (
                <>
                  <label className="mt-4 block text-xs font-bold text-[var(--muted)]">پوشه مقصد</label>
                  <select value={saveFolderId} onChange={(event) => setSaveFolderId(event.target.value)} disabled={saveFolderSaving} className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm">
                    {saveFolderOptions.map((folder) => <option key={folder.id} value={folder.id}>{folder.label}</option>)}
                  </select>
                  <p className="mt-2 text-[11px] leading-5 text-[var(--muted)]">فایل‌ها با نام خروجی فعلی ذخیره می‌شوند. فایل‌های ورودی و خروجی‌های آماده دانلود حذف یا جایگزین نمی‌شوند. سقف فعلی آرشیو تلگرام برای هر فایل ۲۰ مگابایت است.</p>
                  {saveFolderProgress && <p className="mt-3 text-xs text-emerald-500">{saveFolderProgress}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" onClick={() => void saveOutputsToSelectedFolder()} disabled={saveFolderSaving || !saveFolderId || !saveFolderOptions.length} className="min-h-11 flex-1 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white disabled:opacity-40">{saveFolderSaving ? 'در حال ذخیره…' : 'ذخیره در پوشه انتخاب‌شده'}</button>
                    <button type="button" onClick={() => setSaveFolderOpen(false)} disabled={saveFolderSaving} className="min-h-11 rounded-xl border border-[var(--border)] px-4 text-sm disabled:opacity-40">انصراف</button>
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {!scannerOpen && (status || error) && <div className={'rounded-xl border p-3 text-sm ' + (error ? 'border-red-500/30 bg-red-500/5 text-red-400' : 'border-emerald-500/20 bg-emerald-500/5 text-emerald-500')}>
          {error || status}
          {error && <button type="button" onClick={() => setError('')} className="mr-2 align-middle"><X size={15}/></button>}
        </div>}
      </div>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg" multiple className="hidden" onChange={(event) => { const chosen = Array.from(event.currentTarget.files || []); event.currentTarget.value = ''; void loadFiles(chosen); }}/>
      {scannerOpen && <PdfDocumentScanner
        onCancel={() => {
          setScannerOpen(false);
          setActiveTool(scannerReturnTool.current);
          if (scannerReturnTool.current === 'pages') setStudioTab('pages');
        }}
        onSelectFile={() => {
          setScannerOpen(false);
          setActiveTool('pages');
          setStudioTab('pages');
          inputRef.current?.click();
        }}
        onComplete={async (file) => {
          setScannerOpen(false);
          setActiveTool('pages');
          setStudioTab('pages');
          setError('');
          await loadFiles([file]);
        }}
      />}
    </main>
  );
};
