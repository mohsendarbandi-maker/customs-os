import type { RecognitionSample } from './pdfRecognition';

export interface PdfStudioFileSource {
  id:string;
  folder_id:string;
  file_asset_id:string|null;
  original_name:string;
  mime_type:string;
  size_bytes:number;
  storage_path:string|null;
  metadata:Record<string,unknown>;
  created_at:string;
  relative_path:string|null;
}
export interface PdfStudioRecognitionSampleInput {
  documentType:string;
  sampleName:string;
  sourceFilename:string;
  sourceMimeType:string;
  sampleHash:string;
  pageCount:number;
  features:{version:1;featureSource:'local-text-and-ocr';pages:RecognitionSample['features']['pages']};
}
export class CloudflarePdfStudioError extends Error {
  readonly code:string;
  readonly status:number;
  constructor(code:string,status:number){
    const messages:Record<string,string>={
      UNAUTHORIZED:'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
      FORBIDDEN:'برای استفاده از PDF Studio مجوز سازمانی ندارید.',
      PDF_SOURCE_LIST_UNAVAILABLE:'فهرست فایل‌های PDF از D1 دریافت نشد.',
      PDF_RECOGNITION_SAMPLES_UNAVAILABLE:'الگوهای تشخیص از D1 دریافت نشد.',
      PDF_SAMPLE_SAVE_FAILED:'ذخیره الگوی تشخیص در D1 انجام نشد.',
      PDF_SAMPLE_SAVE_NOT_CONFIRMED:'ذخیره الگو توسط D1 تأیید نشد.',
      PDF_SAMPLE_NOT_FOUND:'الگوی تشخیص پیدا نشد یا قبلاً حذف شده است.',
      PDF_SAMPLE_DELETE_FAILED:'حذف الگو از D1 انجام نشد.',
      PDF_SAMPLE_DELETE_NOT_CONFIRMED:'حذف الگو توسط D1 تأیید نشد.',
      SAMPLE_PAGE_LIMIT_EXCEEDED:'برای حفظ سقف ذخیره‌سازی، نمونهٔ تشخیص حداکثر می‌تواند ۱۰۰ صفحه داشته باشد.',
      SAMPLE_TOO_LARGE:'ویژگی‌های استخراج‌شدهٔ نمونه بیش از سقف مجاز هستند. از نمونهٔ کم‌صفحه‌تری استفاده کنید.',
      INVALID_SAMPLE_FEATURES:'ویژگی‌های استخراج‌شده معتبر نیستند؛ نمونه ذخیره نشد.',
      ORIGIN_FORBIDDEN:'درخواست از مبدأ غیرمجاز ارسال شده است.',
    };
    super(messages[code]||'عملیات PDF Studio در Cloudflare انجام نشد.');
    this.name='CloudflarePdfStudioError';this.code=code;this.status=status;
  }
}
async function request<T>(path:string,init:RequestInit={}):Promise<T>{
  let response:Response;
  try{response=await fetch(path,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers,
  }});}catch{throw new CloudflarePdfStudioError('NETWORK_ERROR',0);}
  if(response.status===204)return undefined as T;
  let body:Record<string,unknown>;
  try{body=await response.json() as Record<string,unknown>;}catch{throw new CloudflarePdfStudioError('INVALID_API_RESPONSE',response.status);}
  if(!response.ok)throw new CloudflarePdfStudioError(typeof body.error==='string'?body.error:'REQUEST_FAILED',response.status);
  return body as T;
}
export const cloudflarePdfStudioApi={
  listFiles:(limit=100,offset=0)=>request<{ok:true;items:PdfStudioFileSource[];total:number;limit:number;offset:number}>(
    '/api/pdf-studio/files?'+new URLSearchParams({limit:String(Math.min(200,Math.max(1,limit))),offset:String(Math.max(0,offset))}).toString(),
  ),
  listRecognitionSamples:()=>request<{ok:true;items:RecognitionSample[]} >('/api/pdf-studio/recognition-samples'),
  createRecognitionSample:(input:PdfStudioRecognitionSampleInput)=>request<{ok:true;sample:RecognitionSample;replayed:boolean}>(
    '/api/pdf-studio/recognition-samples',{method:'POST',body:JSON.stringify(input)},
  ),
  deleteRecognitionSample:(id:string)=>request<void>('/api/pdf-studio/recognition-samples/'+encodeURIComponent(id),{method:'DELETE'}),
};
