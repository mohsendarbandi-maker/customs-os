import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2, FileUp, Loader2, Save } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { listCloudflareFileManagerFolders, createCloudflareFileManagerUploadIdempotencyKey, uploadCloudflareFileManagerFile } from '../lib/cloudflareFileManager';
import { parsePreDeclarationDocumentText } from '../lib/preDeclarationLocalExtraction';
import { createPdfOcrWorker } from '../lib/pdfOcrWorker';
import { compareCustomsPreDeclaration, customsPreDeclarationCanApprove, CUSTOMS_PRE_DECLARATION_FIELDS, type CustomsPreDeclarationComparison } from '../lib/customsPreDeclarationCompare';

pdfjsLib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.compat.js';

type ShipmentDocument = { folder_id?: string | null };
type Review = {
  id: string;
  file_asset_id: string;
  document_name: string;
  extractedValues: Record<string,string>;
  comparison: CustomsPreDeclarationComparison[];
  status: string;
  approved_at?: string | null;
  created_at?: string;
};
type Props = { shipmentId: string; documents: ShipmentDocument[]; values: Record<string,string>; registrationOrder?: { order_number?: string | null; bank_name?: string | null; bank_branch?: string | null; bank_branch_code?: string | null; payment_instrument_code?: string | null } | null };

const statusText: Record<string,string> = {
  match: 'مطابق',
  mismatch: 'مغایرت',
  missing_stage2: 'در مرحله ۲ خالی است',
  missing_customs: 'در پیش‌اظهارنامه پیدا نشد',
  optional_empty: 'اختیاری؛ خالی در هر دو',
};

const extractPdfText = async (file: File) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = (content.items as Array<{ str?: string; transform?: number[] }>).filter(item => item.str?.trim());
      const positioned = items.map(item => ({
        text: String(item.str || '').trim(),
        x: Number(item.transform?.[4] || 0),
        y: Number(item.transform?.[5] || 0),
      })).sort((a,b) => b.y-a.y || a.x-b.x);
      const lines: Array<{ y: number; items: Array<{x:number;text:string}> }> = [];
      for (const item of positioned) {
        let line = lines.find(candidate => Math.abs(candidate.y-item.y) < 2.5);
        if (!line) { line = { y: item.y, items: [] }; lines.push(line); }
        line.items.push({ x: item.x, text: item.text });
      }
      pages.push(lines.map(line => {const rtl=line.items.some(item=>/[\\u0600-\\u06ff]/i.test(item.text));return line.items.sort((a,b)=>rtl?b.x-a.x:a.x-b.x).map(item=>item.text).join('  ')}).join('\n'));
      page.cleanup();
    }
    return pages.join('\n');
  } finally {
    await pdf.destroy();
  }
};

const extractScannedPdfText = async (file: File, onProgress: (message:string)=>void) => {
  const bytes=new Uint8Array(await file.arrayBuffer());
  const pdf=await pdfjsLib.getDocument({data:bytes}).promise;
  let worker: Awaited<ReturnType<typeof createPdfOcrWorker>> | null = null;
  try{
    worker=await createPdfOcrWorker((message,progress)=>onProgress(message+' '+Math.round(progress*100)+'٪'));
    const pages:string[]=[];
    for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber+=1){
      onProgress('OCR صفحه '+pageNumber+' از '+pdf.numPages);
      const page=await pdf.getPage(pageNumber);
      const viewport=page.getViewport({scale:1.35});
      const canvas=window.document.createElement('canvas');
      canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
      const context=canvas.getContext('2d',{alpha:false});
      if(!context)throw new Error('ساخت تصویر صفحه برای OCR ممکن نشد.');
      context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
      await page.render({canvasContext:context,viewport}).promise;
      const result=await worker.recognize(canvas);
      pages.push(String(result.data.text||''));
      canvas.width=0;canvas.height=0;page.cleanup();
    }
    return pages.join('\n');
  }finally{
    await worker?.terminate().catch(()=>undefined);
    await pdf.destroy().catch(()=>undefined);
  }
};

export const CustomsPreDeclarationCompare: React.FC<Props> = ({ shipmentId, documents, values, registrationOrder }) => {
  const inputRef = useRef<HTMLInputElement|null>(null);
  const [review,setReview] = useState<Review|null>(null);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const [dirty,setDirty] = useState(false);
  const [expanded,setExpanded] = useState(true);
  const [loading,setLoading] = useState(true);
  const stage2Values = useMemo(() => ({ ...values, regNumber: values.regNumber || registrationOrder?.order_number || '', bankName: values.bankName || registrationOrder?.bank_name || '', bankBranch: values.bankBranch || registrationOrder?.bank_branch || '', bankBranchCode: values.bankBranchCode || registrationOrder?.bank_branch_code || '', lcNumber: values.lcNumber || registrationOrder?.payment_instrument_code || '' }), [values,registrationOrder]);
  const comparison = useMemo(() => review ? compareCustomsPreDeclaration(stage2Values,review.extractedValues) : [], [stage2Values,review]);
  const canApprove = !!review && review.status === 'pending' && !dirty && customsPreDeclarationCanApprove(comparison);

  useEffect(() => {
    let cancelled=false;
    void fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/customs-pre-declaration-review',{credentials:'same-origin',cache:'no-store'})
      .then(async response => {
        const payload=await response.json().catch(()=>({}));
        if(!response.ok||!payload.ok)throw new Error(payload.error||'دریافت نتیجه بررسی پیش‌اظهارنامه ناموفق بود.');
        if(!cancelled&&payload.review)setReview(payload.review as Review);
      })
      .catch(error=>{if(!cancelled)setStatus(error instanceof Error?error.message:'دریافت سابقه بررسی ناموفق بود.')})
      .finally(()=>{if(!cancelled)setLoading(false)});
    return()=>{cancelled=true};
  },[shipmentId]);

  const upload = async (file: File) => {
    setBusy(true);setStatus('در حال خواندن فایل پیش‌اظهارنامه…');
    try {
      if(file.type!=='application/pdf'&&!/\.pdf$/i.test(file.name))throw new Error('فعلاً فقط فایل PDF پیش‌اظهارنامه پشتیبانی می‌شود.');
      let text=await extractPdfText(file);
      let extracted=parsePreDeclarationDocumentText(text);
      if(Object.keys(extracted).length<CUSTOMS_PRE_DECLARATION_FIELDS.length-3){
        setStatus('در حال تکمیل استخراج با OCR محلی فارسی/انگلیسی…');
        try{
          const ocrText=await extractScannedPdfText(file,message=>setStatus(message));
          const ocrValues=parsePreDeclarationDocumentText(ocrText);
          extracted={...ocrValues,...extracted};
        }catch(error){
          if(!Object.keys(extracted).length)throw error;
          setStatus('OCR محلی کامل نشد؛ فیلدهای قابل‌خواندن از متن PDF حفظ شدند و بقیه را می‌توانی دستی تکمیل کنی.');
        }
      }
      if(!Object.keys(extracted).length)throw new Error('حتی پس از OCR محلی نیز فیلدی از پیش‌اظهارنامه شناسایی نشد؛ فایل آپلود نشد.');
      setStatus('در حال ذخیره نسخه اصلی در آرشیو تلگرام…');
      let folderId=documents.find(document=>document.folder_id)?.folder_id||'';
      if(!folderId){
        const folders=await listCloudflareFileManagerFolders();
        folderId=folders.folders.find(folder=>folder.shipment_id===shipmentId)?.id||'';
      }
      if(!folderId)throw new Error('پوشه آرشیو همین محموله پیدا نشد؛ ابتدا پوشه اسناد محموله را در فایل‌منیجر ایجاد کن.');
      const uploadInput={folderId,shipmentId,documentType:'CUSTOMS_DECLARATION_PRINT',documentName:file.name,tags:['پیش‌اظهارنامه گمرک','کنترل نهایی'],operationSections:['pre-declaration-review']};
      const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,uploadInput);
      const uploaded=await uploadCloudflareFileManagerFile(file,{...uploadInput,idempotencyKey});
      setStatus('فایل آرشیو شد؛ در حال ثبت نتیجه تطبیق فیلدها…');
      const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/customs-pre-declaration-review',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'save',fileAssetId:uploaded.fileAssetId,documentName:file.name,extractedValues:extracted}),
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.ok)throw new Error(payload.error||'ثبت نتیجه بررسی پیش‌اظهارنامه ناموفق بود.');
      setReview(payload.review as Review);setDirty(false);setStatus('پیش‌اظهارنامه در آرشیو ذخیره شد و تطبیق اولیه انجام گرفت.');
    } catch(error) {
      setStatus(error instanceof Error?error.message:'آپلود یا بررسی پیش‌اظهارنامه ناموفق بود.');
    } finally {setBusy(false);if(inputRef.current)inputRef.current.value='';}
  };

  const updateValue=(key:string,value:string)=>{
    if(!review)return;
    setReview(current=>current?{...current,extractedValues:{...current.extractedValues,[key]:value}}:current);
    setDirty(true);
  };

  const saveCorrections=async()=>{
    if(!review)return;
    setBusy(true);setStatus('در حال ذخیره اصلاحات و محاسبه مجدد تطبیق…');
    try{
      const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/customs-pre-declaration-review',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'save',fileAssetId:review.file_asset_id,documentName:review.document_name,extractedValues:review.extractedValues}),
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.ok)throw new Error(payload.error||'ذخیره اصلاحات ناموفق بود.');
      setReview(payload.review as Review);setDirty(false);setStatus('اصلاحات ذخیره شد؛ نتیجه تطبیق دوباره محاسبه شد.');
    }catch(error){setStatus(error instanceof Error?error.message:'ذخیره اصلاحات ناموفق بود.')}
    finally{setBusy(false)}
  };

  const approve=async()=>{
    if(!review||!canApprove)return;
    setBusy(true);setStatus('در حال ثبت تأیید نهایی…');
    try{
      const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/customs-pre-declaration-review',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'approve',reviewId:review.id}),
      });
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||!payload.ok){
        if(Array.isArray(payload.comparison))setReview(current=>current?{...current,comparison:payload.comparison}:current);
        throw new Error(payload.error==='PRE_DECLARATION_REVIEW_HAS_UNRESOLVED_FIELDS'?'هنوز مغایرت یا فیلد ناقص وجود دارد؛ تأیید انجام نشد.':payload.error||'تأیید نهایی ناموفق بود.');
      }
      setReview(current=>current?{...current,status:'approved',approved_at:payload.review?.approved_at,comparison:payload.review?.comparison||current.comparison}:current);
      setStatus('پیش‌اظهارنامه با موفقیت تأیید و نتیجه در سابقه محموله ثبت شد.');
    }catch(error){setStatus(error instanceof Error?error.message:'تأیید نهایی ناموفق بود.')}
    finally{setBusy(false)}
  };

  const mismatchCount=comparison.filter(row=>row.status==='mismatch').length;
  const unresolvedCount=comparison.filter(row=>row.status==='missing_customs'||row.status==='missing_stage2').length;
  return (
    <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-black"><FileCheck2 size={18}/>کنترل نهایی پیش‌اظهارنامه صادرشده از گمرک</div>
          <p className="mt-1 text-xs app-muted">فایل PDF گمرک را آپلود کن تا فیلدهای آن با اطلاعات ذخیره‌شده مرحله ۲ مقایسه شوند. این کنترل مستقل از استخراج مرحله ۲ است.</p>
        </div>
        <button type="button" className="rounded-xl border app-border px-3 py-2 text-sm font-bold" onClick={()=>setExpanded(value=>!value)}>{expanded?'بستن':'نمایش کنترل'}</button>
      </div>
      {expanded&&<div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file)}}/>
          <button type="button" disabled={busy} onClick={()=>inputRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><FileUp size={16}/>آپلود پیش‌اظهارنامه گمرک</button>
          {review&&<span className="text-xs app-muted truncate max-w-full">{review.document_name}</span>}
          {loading&&<span className="text-xs app-muted">در حال دریافت سابقه…</span>}
        </div>
        {review&&<>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--surface-2)] p-3"><div className="text-[10px] app-muted">فیلدهای بررسی‌شده</div><div className="mt-1 text-xl font-black">{comparison.length} / {CUSTOMS_PRE_DECLARATION_FIELDS.length}</div></div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3"><div className="text-[10px] app-muted">مغایرت‌ها</div><div className="mt-1 text-xl font-black">{mismatchCount}</div></div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3"><div className="text-[10px] app-muted">فیلدهای ناقص</div><div className="mt-1 text-xl font-black">{unresolvedCount}</div></div>
            <div className="rounded-xl bg-[var(--surface-2)] p-3"><div className="text-[10px] app-muted">وضعیت نهایی</div><div className="mt-1 text-sm font-black">{review.status==='approved'?(customsPreDeclarationCanApprove(comparison)?'تأیید شده':'فرم فعلی با نسخه تأییدشده متفاوت است'):review.status==='superseded'?'اطلاعات مرحله ۲ تغییر کرده':'در انتظار بررسی'}</div></div>
          </div>
          <div className="space-y-2">
            {comparison.map(row=><div key={row.key} className="rounded-xl border app-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{row.label}</b><span className={row.status==='match'?'text-xs text-emerald-600':row.status==='optional_empty'?'text-xs app-muted':'text-xs text-amber-600'}>{statusText[row.status]||row.status}</span></div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-[var(--surface-2)] p-2"><div className="text-[10px] app-muted">اطلاعات مرحله ۲</div><div className="mt-1 text-sm" dir="auto">{row.stage2Value||'—'}</div></div>
                <label className="rounded-lg bg-[var(--surface-2)] p-2"><span className="text-[10px] app-muted">مقدار استخراج‌شده از پیش‌اظهارنامه (قابل اصلاح)</span><input value={review.extractedValues[row.key]||''} onChange={event=>updateValue(row.key,event.target.value)} disabled={busy||review.status==='approved'} className="mt-1 w-full bg-transparent text-sm outline-none" dir="auto" placeholder="مقدار را وارد یا اصلاح کن"/></label>
              </div>
            </div>)}
          </div>
          {dirty&&<button type="button" disabled={busy} onClick={()=>void saveCorrections()} className="inline-flex items-center gap-2 rounded-xl border app-border px-4 py-2 text-sm font-bold disabled:opacity-50"><Save size={16}/>ذخیره اصلاحات و محاسبه مجدد</button>}
          {review.status==='approved'&&customsPreDeclarationCanApprove(comparison)&&<div className="rounded-xl border app-border p-3 text-sm text-emerald-700"><CheckCircle2 className="ml-1 inline" size={16}/>این نسخه از پیش‌اظهارنامه تأیید شده است. اگر اطلاعات مرحله ۲ ذخیره شود و تغییر کرده باشد، تأیید قبلی خودکار از اعتبار می‌افتد.</div>}
          {review.status==='approved'&&!customsPreDeclarationCanApprove(comparison)&&<div className="rounded-xl border app-border p-3 text-sm text-amber-700"><AlertTriangle className="ml-1 inline" size={16}/>مقادیر فعلی فرم مرحله ۲ با نسخه تأییدشده یکسان نیستند. پس از ذخیره تغییرات، تأیید قبلی باطل می‌شود و باید دوباره بررسی انجام شود.</div>}
          {review.status==='superseded'&&<div className="rounded-xl border app-border p-3 text-sm text-amber-700"><AlertTriangle className="ml-1 inline" size={16}/>اطلاعات مرحله ۲ پس از این بررسی تغییر کرده است؛ باید فایل دوباره بررسی و تأیید شود.</div>}
          {review.status==='pending'&&<button type="button" disabled={busy||dirty||!canApprove} onClick={()=>void approve()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white disabled:opacity-40"><CheckCircle2 size={17}/>تأیید نهایی پیش‌اظهارنامه</button>}
          {review.status==='pending'&&!canApprove&&!dirty&&<p className="text-xs text-amber-700">تا زمانی که همه فیلدهای الزامی در دو طرف موجود و برابر نباشند، دکمه تأیید فعال نمی‌شود. مقادیر ناقص را از روی فایل بررسی و تکمیل کن.</p>}
        </>}
        {status&&<p className="rounded-lg bg-[var(--surface-2)] p-3 text-xs app-muted">{status}</p>}
      </div>}
    </section>
  );
};
