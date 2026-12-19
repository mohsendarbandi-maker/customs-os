import React,{useEffect,useRef,useState} from 'react';
import {ArrowRight,Eye,FileSearch,Loader2,Upload,RefreshCw} from 'lucide-react';
import {Link,useSearchParams} from 'react-router-dom';
import {supabase} from '../lib/supabase';
import {safeStorageFilename} from '../lib/safeStorageFilename';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {createWorker} from 'tesseract.js';
import {FilePicker,type FilePickerHandle} from '../components/FilePicker';
import {DOCUMENT_EXTRACTION_PICKER_ENABLED} from '../lib/pdfFeatureFlags';

pdfjsLib.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/legacy/build/pdf.worker.mjs',import.meta.url).toString();
type Doc={id:string;shipment_id:string;document_name:string;original_file_name:string;storage_path:string;mime_type:string;created_at:string};
type Field={key:string;value:string;page:number;confidence:number;source:string};
const norm=(v:string)=>v.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const rules:{key:string;re:RegExp;confidence:number}[]=[
{key:'شماره ثبت سفارش',re:/(?:ثبت\s*سفارش|registration\s*order)[^\d\n]{0,40}([0-9۰-۹]{6,20})/i,confidence:.93},
{key:'شماره بارنامه',re:/(?:B\s*\/\s*L|BILL\s+OF\s+LADING|بارنامه)[^A-Z0-9۰-۹]{0,30}([A-Z0-9۰-۹-]{5,40})/i,confidence:.92},
{key:'شماره فاکتور',re:/(?:invoice\s*(?:no|number)|شماره\s*فاکتور)[^A-Z0-9۰-۹]{0,30}([A-Z0-9۰-۹-]{3,40})/i,confidence:.86},
{key:'کد تعرفه',re:/(?:HS\s*(?:CODE|NO)?|کد\s*تعرفه)[^0-9۰-۹]{0,15}([0-9۰-۹]{6,12})/i,confidence:.9},
{key:'تعداد',re:/(?:quantity|qty|مقدار|تعداد)[^0-9۰-۹]{0,20}([0-9۰-۹.,]+)/i,confidence:.8},
{key:'وزن ناخالص',re:/(?:gross\s*weight|وزن\s*ناخالص)[^0-9۰-۹]{0,20}([0-9۰-۹.,]+)/i,confidence:.82},
{key:'وزن خالص',re:/(?:net\s*weight|وزن\s*خالص)[^0-9۰-۹]{0,20}([0-9۰-۹.,]+)/i,confidence:.82}
];

export const DocumentExtractionPage:React.FC=()=>{
 const[params,setParams]=useSearchParams();
 const[shipments,setShipments]=useState<any[]>([]);
 const[docs,setDocs]=useState<Doc[]>([]);
 const[selectedShipment,setSelectedShipment]=useState(params.get('shipmentId')||'');
 const[selectedDoc,setSelectedDoc]=useState<Doc|null>(null);
 const[fields,setFields]=useState<Field[]>([]);
 const[preview,setPreview]=useState<{url:string;mime:string;page:number}|null>(null);
 const[busy,setBusy]=useState(false);const[message,setMessage]=useState('');const[progress,setProgress]=useState('');
 const canvasRef=useRef<HTMLCanvasElement|null>(null);const fileRef=useRef<HTMLInputElement|null>(null);const pickerRef=useRef<FilePickerHandle|null>(null);

 const load=async()=>{
  setBusy(true);setMessage('');
  try{
   const{data:{user}}=await supabase.auth.getUser();
   if(!user)throw new Error('کاربر وارد نشده است.');
   const{data:p,error:pe}=await supabase.from('profiles').select('organization_id').eq('id',user.id).single();
   if(pe||!p?.organization_id)throw pe||new Error('سازمان کاربر مشخص نیست.');
   const org=p.organization_id;
   const[{data:s,error:se},{data:d,error:de}]=await Promise.all([
    supabase.from('shipments').select('id,shipping_line,bill_of_lading_no,bill_of_lading_year,cargo_count,cargo_count_unit,current_status,display_name').eq('organization_id',org).order('created_at',{ascending:false}),
    supabase.from('customs_documents').select('id,shipment_id,display_name,original_name,storage_path,mime_type,created_at').eq('organization_id',org).order('created_at',{ascending:false})
   ]);
   if(se||de)throw(se||de);
   const rows=s||[];setShipments(rows);
   setDocs((d||[]).map((x:any)=>({...x,document_name:x.display_name||x.original_name||'سند',original_file_name:x.original_name||x.display_name||'سند'})));
   const requested=params.get('shipmentId');
   const valid=requested&&rows.some((x:any)=>x.id===requested)?requested:'';
   const next=valid||selectedShipment&&rows.some((x:any)=>x.id===selectedShipment)?selectedShipment:(rows[0]?.id||'');
   setSelectedShipment(next);
   if(next!==requested){const nextParams=new URLSearchParams(params);if(next)nextParams.set('shipmentId',next);else nextParams.delete('shipmentId');setParams(nextParams,{replace:true});}
  }catch(e:any){setMessage(e?.message||'خطا در دریافت اطلاعات')}
  finally{setBusy(false)}
 };

 useEffect(()=>{void load()},[]);
 useEffect(()=>{if(!preview||preview.mime!=='application/pdf'||!canvasRef.current)return;const render=async()=>{try{const r=await fetch(preview.url);const pdf=await pdfjsLib.getDocument({data:await r.arrayBuffer()}).promise;const p=await pdf.getPage(preview.page);const v=p.getViewport({scale:1.25});const c=canvasRef.current!;c.width=v.width;c.height=v.height;await p.render({canvasContext:c.getContext('2d')!,viewport:v}).promise}catch(e:any){setMessage(e?.message||'خطا در نمایش PDF')}};void render()},[preview]);

 const shipmentDocs=docs.filter(d=>d.shipment_id===selectedShipment);
 const signed=async(path:string)=>{const{data,error}=await supabase.storage.from('customs_documents').createSignedUrl(path,600);if(error)throw error;return data.signedUrl};
 const loadSavedFields=async(d:Doc)=>{const{data,error}=await supabase.from('shipment_document_extractions').select('field_key,extracted_value,page_number,confidence,extraction_method').eq('document_id',d.id).order('field_key');if(error)throw error;setFields((data||[]).filter(x=>x.extracted_value).map(x=>({key:x.field_key,value:x.extracted_value,page:x.page_number||1,confidence:Number(x.confidence||0),source:x.extraction_method||'saved'})))};
 const show=async(d:Doc,page=1)=>{try{const url=await signed(d.storage_path);setSelectedDoc(d);setPreview({url,mime:d.mime_type||'',page});await loadSavedFields(d)}catch(e:any){setMessage(e?.message||'نمایش سند ممکن نیست')}};

 const extract=async(file:File)=>{const out:Field[]=[];if(file.type==='application/pdf'){const pdf=await pdfjsLib.getDocument({data:await file.arrayBuffer()}).promise;for(let n=1;n<=pdf.numPages;n++){setProgress(`خواندن صفحه ${n} از ${pdf.numPages}`);const page=await pdf.getPage(n);const c=await page.getTextContent();const text=(c.items as any[]).map(x=>x.str||'').join(' ');for(const r of rules){if(out.some(x=>x.key===r.key))continue;const m=text.match(r.re);if(m)out.push({key:r.key,value:norm(m[1]),page:n,confidence:r.confidence,source:'PDF text'})}}}else if(file.type.startsWith('image/')){setProgress('OCR فارسی/انگلیسی در حال اجراست…');const worker=await createWorker('fas+eng');try{const{data}=await worker.recognize(file);for(const r of rules){const m=data.text.match(r.re);if(m)out.push({key:r.key,value:norm(m[1]),page:1,confidence:Math.min(.88,r.confidence-.08),source:'Tesseract OCR'})}}finally{await worker.terminate()}}return out};

 const upload=async(file:File)=>{
  if(!selectedShipment)return setMessage('ابتدا محموله را انتخاب کنید.');
  setBusy(true);setMessage('');
  try{
   const{data:{user}}=await supabase.auth.getUser();if(!user)throw new Error('کاربر وارد نشده است.');
   const{data:p}=await supabase.from('profiles').select('organization_id').eq('id',user.id).single();if(!p?.organization_id)throw new Error('سازمان کاربر مشخص نیست.');
   const id=crypto.randomUUID();const path=`${p.organization_id}/${selectedShipment}/${id}-${safeStorageFilename(file.name)}`;
   setProgress('در حال ذخیره سند...');const{error:up}=await supabase.storage.from('customs_documents').upload(path,file,{upsert:false,contentType:file.type});if(up)throw up;
   const name=window.prompt('نام نمایشی سند را وارد کنید:',file.name)?.trim()||file.name;
   const{data:doc,error:de}=await supabase.from('customs_documents').insert({id,organization_id:p.organization_id,shipment_id:selectedShipment,original_name:file.name,display_name:name,storage_path:path,mime_type:file.type||'application/octet-stream',size_bytes:file.size,created_by:user.id,status:'review',tags:[]}).select('*').single();
   if(de){await supabase.storage.from('customs_documents').remove([path]);throw de}
   setProgress('در حال استخراج و ذخیره خوانش سند...');const extracted=await extract(file);
   if(extracted.length){const rows=extracted.map(f=>({organization_id:p.organization_id,shipment_id:selectedShipment,document_id:doc.id,field_key:f.key,field_label:f.key,extracted_value:f.value,confidence:f.confidence,page_number:f.page,extraction_method:f.source}));const{error:ee}=await supabase.from('shipment_document_extractions').upsert(rows,{onConflict:'shipment_id,document_id,field_key'});if(ee)throw ee}
   setFields(extracted);setProgress('');setMessage('سند ذخیره شد و خوانش آن نیز ذخیره شد.');await load();await show(doc)
  }catch(e:any){setProgress('');setMessage(e?.message||'خطا در ذخیره یا استخراج سند')}finally{setBusy(false)}
 };

 return <main dir="rtl" className="min-h-screen p-4 sm:p-6 lg:p-8 bg-slate-950 text-slate-100"><div className="max-w-[1500px] mx-auto space-y-5">
  <header className="flex items-center justify-between"><div><div className="text-xs text-slate-500">DOCUMENT MANAGER / SHIPMENT FOLDER</div><h1 className="text-2xl font-black mt-1">فایل‌منیجر اسناد محموله</h1><p className="text-xs text-slate-400 mt-1">همان اسناد ثبت‌شده در فایل‌منیجر محموله در اینجا نمایش داده می‌شوند.</p></div><div className="flex gap-2"><Link to="/documents" className="px-4 py-2 rounded-xl border border-slate-700">فایل‌منیجر</Link><Link to="/operations?tab=pre-declaration" className="px-4 py-2 rounded-xl bg-emerald-600 font-bold text-sm"><FileSearch className="inline ml-1" size={16}/>ورود اطلاعات و استخراج همه</Link><Link to="/operations" className="px-4 py-2 rounded-xl border border-slate-700"><ArrowRight className="inline ml-1" size={16}/>عملیات</Link></div></header>
  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5"><div className="grid md:grid-cols-[1fr_auto] gap-3 items-end"><label className="block"><span className="text-sm text-slate-300">پوشه محموله</span><select value={selectedShipment} onChange={e=>{const v=e.target.value;setSelectedShipment(v);setSelectedDoc(null);setPreview(null);setFields([]);const p=new URLSearchParams(params);if(v)p.set('shipmentId',v);else p.delete('shipmentId');setParams(p,{replace:true})}} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-3"><option value="">انتخاب محموله</option>{shipments.map(s=><option key={s.id} value={s.id}>{s.display_name||`${s.cargo_count||'—'} ${s.cargo_count_unit||''} · ${s.shipping_line||'—'} · B/L ${s.bill_of_lading_no||'—'}`}</option>)}</select></label>{DOCUMENT_EXTRACTION_PICKER_ENABLED ? (<><button type="button" className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-center" disabled={busy||!selectedShipment} onClick={()=>pickerRef.current?.open()}><Upload className="inline ml-1" size={17}/> افزودن سند</button><FilePicker ref={pickerRef} accept="application/pdf,.pdf,image/*" multiple={false} allowPageSelection initialOutputMode="original" disabled={busy||!selectedShipment} onFilesSelected={(files)=>{if(files[0])void upload(files[0]);}}/></>) : (<label className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-center cursor-pointer"><Upload className="inline ml-1" size={17}/> افزودن سند<input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" disabled={busy||!selectedShipment} onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.currentTarget.value=''}}/></label>)}</div>
  {message&&<div className="mt-3 rounded-xl border border-slate-700 p-3 text-sm">{message}</div>}{busy&&<div className="mt-3 text-xs text-slate-400 flex items-center gap-2"><Loader2 className="animate-spin" size={15}/>{progress}</div>}</section>
  <div className="grid lg:grid-cols-[300px_1fr_1fr] gap-5"><section className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="flex items-center justify-between mb-3"><h2 className="font-bold">اسناد این محموله ({shipmentDocs.length})</h2><button onClick={()=>void load()} className="text-slate-400" title="بروزرسانی"><RefreshCw size={15}/></button></div>{!selectedShipment?<div className="text-sm text-slate-500 py-10 text-center">محموله‌ای برای نمایش انتخاب نشده.</div>:shipmentDocs.length===0?<div className="text-sm text-slate-500 py-10 text-center">هنوز سندی برای این محموله ثبت نشده.</div>:<div className="space-y-2">{shipmentDocs.map(d=><button key={d.id} onClick={()=>void show(d)} className={`w-full text-right rounded-xl border p-3 ${selectedDoc?.id===d.id?'border-blue-500 bg-blue-950/30':'border-slate-800 bg-slate-950'}`}><div className="font-bold text-sm">{d.document_name}</div><div className="text-[11px] text-slate-500 mt-1">{d.original_file_name}</div></button>)}</div>}</section>
  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="flex items-center gap-2 mb-3"><FileSearch size={18}/><h2 className="font-bold">خوانش ذخیره‌شده سند</h2></div>{fields.length===0?<div className="text-sm text-slate-500 py-10 text-center">سندی را انتخاب کنید یا یک سند جدید اضافه کنید.</div>:<div className="space-y-2">{fields.map(f=><div key={f.key} className="rounded-xl border border-amber-700/50 bg-amber-950/20 p-3"><div className="font-bold">{f.key}</div><div className="text-lg font-black mt-1" dir="ltr">{f.value}</div><div className="text-[11px] text-slate-500 mt-1">صفحه {f.page} · {f.source} · اطمینان {Math.round(f.confidence*100)}%</div></div>)}</div>}</section>
  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="flex items-center justify-between mb-3"><h2 className="font-bold">اصل سند</h2>{selectedDoc&&<button onClick={()=>void show(selectedDoc)} className="text-xs px-3 py-1.5 rounded-lg border border-slate-700"><Eye className="inline ml-1" size={14}/>نمایش</button>}</div>{!selectedDoc?<div className="text-sm text-slate-500 py-10 text-center">سندی انتخاب نشده.</div>:selectedDoc.mime_type?.startsWith('image/')&&preview?<img src={preview.url} className="max-h-[70vh] w-full object-contain bg-white rounded-lg"/>:<canvas ref={canvasRef} className="max-w-full mx-auto bg-white rounded-lg"/>}</section></div>
 </div></main>
};
export default DocumentExtractionPage;
