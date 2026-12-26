import React,{useEffect,useState,useRef}from'react';import{ArrowLeft,CalendarDays,CheckCircle2,ClipboardPaste,FileUp,Loader2,Save}from'lucide-react';import{Link,useSearchParams}from'react-router-dom';import{makeClientId}from'../lib/clientId';import{supabase}from'../lib/supabase';import{useAuth}from'../context/AuthContext';import{useAutosavedDraft,formDraftKey}from'../hooks/useAutosavedDraft';import{FormDraftIndicator}from'../components/FormDraftIndicator';
import {ShipmentStageCosts} from '../features/finance/ShipmentStageCosts';
import {JalaliDateTimePicker} from '../features/reminders/JalaliDateTimePicker';
import { parseDeclarationSmartPaste } from '../lib/declarationSmartPaste';
import { zonedJalaliToDate } from '../lib/jalali';
import { isCloudflareD1AuthHost } from '../lib/recoveryHost';
import { listCloudflareFileManagerFolders, createCloudflareFileManagerUploadIdempotencyKey, uploadCloudflareFileManagerFile } from '../lib/cloudflareFileManager';
import { ShipmentShipPassControl } from '../components/ShipmentShipPassControl';
import {FileManagerFilePicker, type FileManagerFileReference} from '../features/file-manager/FileManagerFilePicker';
type Shipment={id:string;bill_of_lading_no:string|null;cargo_count:number|null;cargo_count_unit:string|null;client_id:string|null;display_name:string|null;vessel_id:string|null;customs_office_id?:string|null};type Declaration={id:string;shipment_id:string|null;kottaj_number:string;declaration_date:string;customs_path:string|null;payment_reference:string|null;total_duties_irr:number|null;declaration_file_name:string|null;customs_office_id?:string|null;customs_regime?:string|null};const paths:Record<string,string>={green:'سبز',yellow:'زرد',red:'قرمز'};const regimeLabels:Record<string,string>={import_definitive:'واردات قطعی',export_definitive:'صادرات قطعی',temporary_export:'صادرات موقت',import_temporary:'ورود موقت',temporary_processing:'ورود موقت برای پردازش',re_export:'مرجوعی / اعاده به خارج',external_transit:'ترانزیت خارجی',internal_transit:'ترانزیت داخلی',re_import:'ورود مجدد',cabotage:'کابوتاژ',customs_warehouse:'ورود به انبار گمرکی',free_zone:'رویه منطقه آزاد',other:'سایر رویه‌ها'};const storageExtension=(file:File):'pdf'|'jpg'|'png'|null=>{const type=file.type.toLowerCase();const name=file.name.toLowerCase();if(type==='application/pdf'||name.endsWith('.pdf'))return'pdf';if(type==='image/jpeg'||name.endsWith('.jpg')||name.endsWith('.jpeg'))return'jpg';if(type==='image/png'||name.endsWith('.png'))return'png';return null};const storageMimeType=(ext:'pdf'|'jpg'|'png')=>ext==='pdf'?'application/pdf':ext==='jpg'?'image/jpeg':'image/png';const amount=(v:string)=>{const n=Number(v.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٬,]/g,''));return Number.isFinite(n)?n:null};const formatKottajDate=(value:string)=>{const d=new Date(value);return Number.isNaN(d.getTime())?'انتخاب تاریخ':new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',dateStyle:'full',timeStyle:'short'}).format(d)};
export const DeclarationRegistrationPage:React.FC=()=>{const{profile}=useAuth();const useCloudflare=isCloudflareD1AuthHost();const[p]=useSearchParams();const initial=p.get('shipmentId')||'';const[shipment,setShipment]=useState<Shipment|null>(null);const[selected,setSelected]=useState(initial);const[decl,setDecl]=useState<Declaration|null>(null);const[kottaj,setKottaj]=useState('');const[date,setDate]=useState(new Date().toISOString());const[datePickerOpen,setDatePickerOpen]=useState(false);const[datePickerAllDay,setDatePickerAllDay]=useState(false);const[payment,setPayment]=useState('');const[total,setTotal]=useState('');const[path,setPath]=useState('');const[evaluatorNumber,setEvaluatorNumber]=useState('');const[pasteText,setPasteText]=useState('');const[pasteSummary,setPasteSummary]=useState('');const[file,setFile]=useState<File|null>(null);const[busy,setBusy]=useState(false);const[error,setError]=useState('');const[msg,setMsg]=useState('');const[ref]=useState(()=>React.createRef<HTMLInputElement>());const[officeSummary,setOfficeSummary]=useState('');const[regime,setRegime]=useState('');const[selectedFileManagerFile,setSelectedFileManagerFile]=useState<FileManagerFileReference|null>(null);const[fileManagerPickerOpen,setFileManagerPickerOpen]=useState(false);
const formDraft=useAutosavedDraft(
 formDraftKey(profile?.id,`declaration-registration:${initial}`,profile?.organization_id),
 {kottaj,date,payment,total,path,evaluatorNumber,pasteText},
 (draft:{kottaj?:string;date?:string;payment?:string;total?:string;path?:string;evaluatorNumber?:string;pasteText?:string})=>{
  if(typeof draft.kottaj==='string')setKottaj(draft.kottaj);
  if(typeof draft.date==='string')setDate(draft.date);
  if(typeof draft.payment==='string')setPayment(draft.payment);
  if(typeof draft.total==='string')setTotal(draft.total);
  if(typeof draft.path==='string')setPath(draft.path);
  if(typeof draft.evaluatorNumber==='string')setEvaluatorNumber(draft.evaluatorNumber);
  if(typeof draft.pasteText==='string')setPasteText(draft.pasteText);
 },
);
const load=async(id:string)=>{if(!id)return;setSelected(id);setError('');
if(useCloudflare){
 try{
  const response=await fetch('/api/declaration-registration/'+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok)throw new Error(typeof data.error==='string'?data.error:'DECLARATION_READ_FAILED');
  const s=data.shipment as Shipment|null,d=data.declaration as Declaration|null;
  if(s)setShipment(s);
  setDecl(d||null);setOfficeSummary(String(data.officeSummary||''));setRegime(String(data.customsRegime||''));
  const preserveLocalDraft=formDraft.hasDraftRef.current||['saving','saved','restored'].includes(formDraft.statusRef.current);
  if(d&&!preserveLocalDraft){
   formDraft.clearDraft();setKottaj(d.kottaj_number||'');setDate(d.declaration_date||date);
   setPayment(d.payment_reference||'');setTotal(d.total_duties_irr==null?'':String(d.total_duties_irr));
   setPath(d.customs_path||'');setEvaluatorNumber(String(data.evaluatorNumber||''));
  }else if(!d&&!preserveLocalDraft){setEvaluatorNumber('');}
 }catch(reason){setError(reason instanceof Error?reason.message:'خواندن اطلاعات مرحله ۳ ناموفق بود.');}
 return;
}
const[{data:s,error:se},{data:d,error:de}]=await Promise.all([supabase.from('shipments').select('id,bill_of_lading_no,cargo_count,cargo_count_unit,client_id,display_name,vessel_id,customs_office_id').eq('id',id).maybeSingle(),supabase.from('customs_declarations').select('id,shipment_id,kottaj_number,declaration_date,customs_path,payment_reference,total_duties_irr,declaration_file_name,customs_office_id,customs_regime').eq('shipment_id',id).order('created_at',{ascending:false}).limit(1).maybeSingle()]);if(se)throw se;if(s)setShipment(s as Shipment);if(de)throw de;const{data:preInfo,error:preError}=await supabase.from('shipment_customs_data').select('customs_office_id,customs_regime').eq('shipment_id',id).maybeSingle();if(preError)throw preError;const officeId=d?.customs_office_id||preInfo?.customs_office_id||s?.customs_office_id||'';const currentRegime=d?.customs_regime||preInfo?.customs_regime||'';setRegime(currentRegime);if(officeId){const{data:office,error:officeError}=await supabase.from('customs_offices').select('code,name,city').eq('id',officeId).maybeSingle();if(officeError)throw officeError;setOfficeSummary(office?`${office.code} · ${office.name} — ${office.city}`:'گمرک ثبت‌شده')}else setOfficeSummary('');const preserveLocalDraft=formDraft.hasDraftRef.current||['saving','saved','restored'].includes(formDraft.statusRef.current);if(d){setDecl(d as Declaration);if(!preserveLocalDraft){formDraft.clearDraft();setKottaj(d.kottaj_number||'');setDate(d.declaration_date||date);setPayment(d.payment_reference||'');setTotal(d.total_duties_irr==null?'':String(d.total_duties_irr));setPath(d.customs_path||'')}}};
useEffect(()=>{if(initial)void load(initial)},[initial]);
const applySmartPaste=(value:string)=>{
 setPasteText(value);
 const parsed=parseDeclarationSmartPaste(value);
 const applied:string[]=[];
 if(parsed.kottajNumber){setKottaj(parsed.kottajNumber);applied.push('کوتاژ');}
 if(parsed.jalaliDate){const parts=parsed.jalaliDate.split('/').map(Number);setDate(zonedJalaliToDate(parts[0],parts[1],parts[2],9,0,0,'Asia/Tehran').toISOString());applied.push('تاریخ');}
 if(parsed.customsPath){setPath(parsed.customsPath);applied.push('مسیر');}
 if(parsed.evaluatorNumber){setEvaluatorNumber(parsed.evaluatorNumber);applied.push('ارزیاب');}
 if(parsed.paymentReference){setPayment(parsed.paymentReference);applied.push('شناسه');}
 if(parsed.totalDutiesIrr){setTotal(parsed.totalDutiesIrr);applied.push('مبلغ');}
 const header=parsed.shipmentLabel?(parsed.shipmentLabel+(parsed.packageCount?' · '+parsed.packageCount+' '+parsed.packageUnit:'')):'';
 setPasteSummary((header?'عنوان/تعداد جهت تطبیق: '+header+' — ':'')+(applied.length?'تکمیل خودکار: '+applied.join('، '):value.trim()?'هنوز فیلد قابل‌شناسایی پیدا نشد.':''));
};
const registrationError=(code:string)=>{
 const messages:Record<string,string>={
  SHIPMENT_NOT_FOUND:'محموله پیدا نشد یا به این سازمان تعلق ندارد.',
  CUSTOMS_OFFICE_REQUIRED:'ابتدا گمرک محل اظهار را در مرحله قبل اظهار انتخاب و ذخیره کنید.',
  CUSTOMS_REGIME_REQUIRED:'ابتدا رویه گمرکی را در مرحله قبل اظهار انتخاب و ذخیره کنید.',
  KOTTAJ_REQUIRED:'شماره کوتاژ را وارد کنید.',
  INVALID_CUSTOMS_PATH:'رنگ مسیر گمرکی معتبر نیست.',
  INVALID_DECLARATION_DATE:'تاریخ کوتاژ معتبر نیست.',
  INVALID_TOTAL_DUTIES:'مبلغ باید عدد صحیح و معتبر باشد.',
  KOTTAJ_ALREADY_EXISTS:'این شماره کوتاژ قبلاً برای محموله دیگری ثبت شده است.',
  DECLARATION_SAVE_CONFLICT:'اطلاعات اظهار هم‌زمان تغییر کرده است؛ صفحه را تازه‌سازی کنید.',
  DECLARATION_SAVE_FAILED:'ذخیره اظهار در پایگاه داده انجام نشد.',
 };
 return messages[code]||('ثبت اظهار انجام نشد: '+code);
};
const uploadCloudflareDeclarationFile=async(declarationId:string,selectedFile:File):Promise<Declaration>=>{
 const ext=storageExtension(selectedFile);
 if(!ext)throw new Error('فقط فایل‌های PDF، JPG و PNG برای اظهارنامه مجاز هستند.');
 if(selectedFile.size<=0||selectedFile.size>20*1024*1024)throw new Error('حجم فایل اظهارنامه باید حداکثر ۲۰ مگابایت باشد.');
 const folderResult=await listCloudflareFileManagerFolders();
 const declarationFolder=folderResult.folders.find(folder=>folder.folder_type==='declaration'&&folder.shipment_id===selected);
 if(!declarationFolder)throw new Error('پوشه «اسناد اظهارنامه و کوتاژ» برای این محموله در فایل‌منیجر پیدا نشد.');
 const tags=['اظهارنامه','کوتاژ:'+kottaj.trim()];
 const operationSections:string[]=[];
 const uploadContext={folderId:declarationFolder.id,shipmentId:selected,documentType:'CUSTOMS_DECLARATION_PRINT',documentName:'اظهارنامه '+kottaj.trim(),tags,operationSections};
 const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(selectedFile,uploadContext);
 const uploaded=await uploadCloudflareFileManagerFile(selectedFile,{...uploadContext,idempotencyKey});
 const response=await fetch('/api/declaration-registration/'+encodeURIComponent(selected)+'/file',{
  method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({fileManagerFileId:uploaded.fileAssetId}),
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.ok||!result.declaration){
  const messages:Record<string,string>={
   DECLARATION_FILE_SCOPE_MISMATCH:'این فایل متعلق به محموله یا صاحب کالای دیگری است.',
   DECLARATION_NOT_FOUND:'ابتدا اطلاعات اظهارنامه را ثبت کنید.',
   DECLARATION_FILE_NOT_AVAILABLE:'رسید فایل در فایل‌منیجر پیدا نشد یا فایل آرشیو شده است.',
  };
  throw new Error(messages[String(result.error||'')]||('فایل در آرشیو ذخیره شد اما اتصال آن به اظهارنامه کامل نشد: '+String(result.error||'خطای نامشخص')));
 }
 return result.declaration as Declaration;
};
const register=async()=>{
 if(!selected)return setError('محموله مشخص نیست. از مدیریت محموله وارد مرحله ۳ شوید.');
 if(useCloudflare){
  if(!kottaj.trim())return setError('شماره پروانه / کوتاژ را وارد کنید.');
  if(file&&!storageExtension(file))return setError('فقط فایل‌های PDF، JPG و PNG مجاز هستند.');
  if(!path)return setError('مسیر گمرکی را انتخاب کنید.');
  if(!profile?.organization_id)return setError('اطلاعات سازمان کاربر آماده نیست.');
  setBusy(true);setError('');setMsg('');
  try{
   const response=await fetch('/api/declaration-registration/'+encodeURIComponent(selected),{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({kottajNumber:kottaj.trim(),declarationDate:new Date(date).toISOString(),customsPath:path,
     evaluatorNumber:evaluatorNumber.trim()||null,paymentReference:payment.trim()||null,totalDutiesIrr:total.trim()||null}),
   });
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw new Error(registrationError(String(result.error||'REQUEST_FAILED')));
   const saved=result.declaration as Declaration|null;
   if(!saved?.id)throw new Error('پاسخ ذخیره‌سازی معتبر نیست؛ دوباره وضعیت اظهار را بررسی کنید.');
   setDecl(saved);
   formDraft.clearDraft();
   if(file){
    const linked=await uploadCloudflareDeclarationFile(saved.id,file);
    setDecl(linked);setFile(null);if(ref.current)ref.current.value='';
    setMsg('اطلاعات اظهار ذخیره شد و فایل اظهارنامه در پوشه اسناد اظهارنامه آرشیو تلگرام بارگذاری و به همین اظهارنامه متصل شد.');
   }else{
    setSelectedFileManagerFile(null);
    setMsg(result.evaluatorSaved===false
     ? 'اطلاعات اظهار ذخیره شد، اما شماره ارزیاب ذخیره نشد؛ یک‌بار دیگر ثبت را بزنید.'
     : 'اطلاعات اظهار با موفقیت در Cloudflare D1 ذخیره شد.');
   }
  }catch(reason){setError(reason instanceof Error?reason.message:'ثبت اظهارنامه انجام نشد.');}
  finally{setBusy(false);}
  return;
}
const{data:preInfo,error:preError}=await supabase.from('shipment_customs_data').select('customs_office_id,customs_regime').eq('shipment_id',selected).maybeSingle();if(preError)return setError(preError.message);if(!preInfo?.customs_office_id)return setError('پیش از ثبت اظهار، گمرک محل اظهار را در مرحله «قبل اظهار» انتخاب و ذخیره کنید.');if(!preInfo?.customs_regime)return setError('پیش از ثبت اظهار، رویه گمرکی را در مرحله «قبل اظهار» انتخاب و ذخیره کنید.');if(!kottaj.trim())return setError('شماره پروانه / کوتاژ را وارد کنید.');if(!path)return setError('مسیر گمرکی را انتخاب کنید.');if(file&&!storageExtension(file))return setError('فقط فایل‌های PDF، JPG و PNG مجاز هستند.');if(!profile?.organization_id)return setError('اطلاعات سازمان کاربر آماده نیست.');setBusy(true);setError('');try{const{data:id,error:e}=await supabase.rpc('register_shipment_declaration',{p_shipment_id:selected,p_kottaj_number:kottaj.trim(),p_declaration_date:new Date(date).toISOString(),p_customs_path:path,p_payment_reference:payment.trim()||null,p_total_duties_irr:amount(total),p_case_id:null});if(e)throw e;const did=String(id);const{error:metadataError}=await supabase.from('customs_declarations').update({customs_office_id:preInfo.customs_office_id,customs_regime:preInfo.customs_regime}).eq('id',did).eq('organization_id',profile.organization_id);if(metadataError)throw metadataError;if(file){const ext=storageExtension(file);if(!ext)throw new Error('فقط فایل‌های PDF، JPG و PNG مجاز هستند.');const mimeType=storageMimeType(ext);const sp=`${profile.organization_id}/${selected}/${did}/${makeClientId()}.${ext}`;const{error:u}=await supabase.storage.from('customs_documents').upload(sp,file,{upsert:false,contentType:mimeType});if(u)throw u;const{error:f}=await supabase.rpc('set_declaration_file',{p_declaration_id:did,p_storage_path:sp,p_file_name:file.name});if(f)throw f;const{error:clearLinkError}=await supabase.from('customs_declarations').update({declaration_file_manager_file_id:null}).eq('id',did).eq('organization_id',profile.organization_id);if(clearLinkError)throw clearLinkError;const{error:de}=await supabase.from('customs_documents').insert({organization_id:profile.organization_id,case_id:null,shipment_id:selected,document_type:'CUSTOMS_DECLARATION_PRINT',original_name:file.name,display_name:`اظهارنامه ${kottaj.trim()}`,storage_path:sp,mime_type:mimeType,size_bytes:file.size,status:'uploaded',document_number:kottaj.trim(),issue_date:new Date(date).toISOString().slice(0,10)});if(de)throw de}else if(selectedFileManagerFile){const selectedPath=selectedFileManagerFile.storage_path||(selectedFileManagerFile.file_asset_id?'telegram://'+selectedFileManagerFile.file_asset_id:'');if(!selectedPath)throw new Error('مسیر فایل انتخاب‌شده معتبر نیست.');const{error:fileLinkError}=await supabase.rpc('set_declaration_file',{p_declaration_id:did,p_storage_path:selectedPath,p_file_name:selectedFileManagerFile.original_name});if(fileLinkError)throw fileLinkError;const{error:pointerError}=await supabase.from('customs_declarations').update({declaration_file_manager_file_id:selectedFileManagerFile.id}).eq('id',did).eq('organization_id',profile.organization_id);if(pointerError)throw pointerError;}const{error:ci}=await supabase.rpc('initialize_declaration_checklist',{p_declaration_id:did});if(ci)throw ci;formDraft.clearDraft();setMsg('اظهارنامه ثبت شد و برای عملیات گمرکی آماده است.');await load(selected);setDecl(await getDecl(did));}catch(e:any){setError(e?.message||'ثبت اظهارنامه انجام نشد')}finally{setBusy(false)}};const getDecl=async(id:string)=>{const{data,error}=await supabase.from('customs_declarations').select('id,shipment_id,kottaj_number,declaration_date,customs_path,payment_reference,total_duties_irr,declaration_file_name,customs_office_id,customs_regime').eq('id',id).maybeSingle();if(error)throw error;return data as Declaration|null};
return <main dir="rtl" className="native-workflow-screen min-h-screen p-4 md:p-8" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-5xl mx-auto space-y-5"><header className="flex items-center justify-between"><div><div className="text-xs app-muted">مرحله ۳</div><h1 className="text-2xl font-black">ثبت اظهار</h1><p className="text-sm app-muted mt-1">اظهارنامه ثبت‌شده در EPL را برای همین محموله ثبت کنید.</p><div className="mt-2"><FormDraftIndicator status={formDraft.status} onSave={formDraft.saveDraftNow}/></div></div><Link to={`/operations?tab=pre-declaration&shipmentId=${encodeURIComponent(selected)}`} className="px-4 py-2 rounded-xl border app-border"><ArrowLeft className="inline ml-1" size={15}/>مرحله قبل</Link></header>{error&&<div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-500">{error}</div>}{msg&&<div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-600"><CheckCircle2 className="inline ml-2" size={16}/>{msg}</div>}{shipment&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm"><div><span className="app-muted">محموله</span><div className="font-black mt-1">{shipment.display_name||'—'}</div></div><div><span className="app-muted">B/L</span><div className="font-bold mt-1">{shipment.bill_of_lading_no||'—'}</div></div><div><span className="app-muted">گمرک اظهار</span><div className="font-bold mt-1">{officeSummary||'انتخاب نشده'}</div></div><div><span className="app-muted">رویه گمرکی</span><div className="font-bold mt-1">{regimeLabels[regime]||'انتخاب نشده'}</div></div><div><span className="app-muted">تعداد</span><div className="font-bold mt-1">{shipment.cargo_count||'—'} {shipment.cargo_count_unit||''}</div></div><div><span className="app-muted">شناسه محموله</span><div className="font-mono text-xs mt-1">{shipment.id}</div></div></div></section>}{useCloudflare&&shipment&&<ShipmentShipPassControl shipmentId={shipment.id}/>}{selected&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="mb-5 rounded-xl border app-border bg-[var(--surface-2)] p-4"><div className="mb-2 flex items-center gap-2 font-black"><ClipboardPaste size={18}/>ورود سریع اطلاعات اظهار (Smart Paste)</div><textarea value={pasteText} onChange={e=>applySmartPaste(e.target.value)} placeholder={'متن اظهارنامه را اینجا Paste کنید؛ نمونه:\nفولاد ماهان تبریز - 81 رول\nشماره کوتاژ : 38788551\nتاریخ کوتاژ : 1405/10/3\nرنگ مسیر : RED   ارزیاب 3\nشناسه : 204001174110500008100017246464\nمبلغ : 83083117099'} className="w-full min-h-40 rounded-xl border app-border bg-[var(--surface)] p-3 text-sm leading-7"/>{pasteSummary&&<div className="mt-2 text-xs app-muted">{pasteSummary}</div>}<p className="mt-2 text-xs app-muted">با چسباندن متن، فیلدهای شناخته‌شده خودکار پر می‌شوند؛ خط اول فقط برای تطبیق نام محموله و تعداد نمایش داده می‌شود و اطلاعات مرحله ۱ را تغییر نمی‌دهد.</p></div><div className="grid md:grid-cols-2 gap-4"><label><span className="block text-sm mb-1">شماره پروانه / کوتاژ *</span><input value={kottaj} onChange={e=>setKottaj(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label><span className="block text-sm mb-1">تاریخ کوتاژ / اظهار *</span><button type="button" onClick={()=>setDatePickerOpen(true)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-right flex items-center gap-2"><CalendarDays size={17}/><span className="flex-1">{formatKottajDate(date)}</span><span className="text-xs app-muted">تقویم شمسی</span></button></label><label><span className="block text-sm mb-1">شناسه پرداخت</span><input value={payment} onChange={e=>setPayment(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label><span className="block text-sm mb-1">مبلغ گمرکی (ریال)</span><input value={total} onChange={e=>setTotal(e.target.value)} inputMode="numeric" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label><span className="block text-sm mb-1">مسیر گمرکی *</span><select value={path} onChange={e=>setPath(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب مسیر</option><option value="green">سبز</option><option value="yellow">زرد</option><option value="red">قرمز</option></select></label><label><span className="block text-sm mb-1">شماره ارزیاب</span><input value={evaluatorNumber} onChange={e=>setEvaluatorNumber(e.target.value)} inputMode="numeric" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3" placeholder="مثلاً ۳"/></label>{useCloudflare?<div><span className="block text-sm mb-1">فایل اظهارنامه (PDF، JPG یا PNG)</span><input ref={ref} type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>setFile(e.target.files?.[0]||null)} className="hidden"/><button type="button" onClick={()=>ref.current?.click()} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-right truncate"><FileUp className="inline ml-2" size={16}/>{file?.name||decl?.declaration_file_name||'انتخاب فایل اظهارنامه'}</button><span className="block mt-1 text-xs app-muted">پس از زدن «ثبت اظهار»، فایل به پوشه اسناد اظهارنامه همین محموله در آرشیو تلگرام ارسال و به اظهارنامه متصل می‌شود. سقف فایل ۲۰ مگابایت است.</span></div>:<div><span className="block text-sm mb-1">فایل اظهارنامه</span><input ref={ref} type="file" accept="application/pdf,image/jpeg,image/png" onChange={e=>{setFile(e.target.files?.[0]||null);setSelectedFileManagerFile(null)}} className="hidden"/><div className="flex gap-2"><button type="button" onClick={()=>ref.current?.click()} className="min-w-0 flex-1 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-right truncate"><FileUp className="inline ml-2" size={16}/>{file?.name||selectedFileManagerFile?.original_name||decl?.declaration_file_name||'انتخاب فایل اظهارنامه'}</button><button type="button" onClick={()=>setFileManagerPickerOpen(true)} className="shrink-0 rounded-xl border app-border bg-[var(--surface-2)] px-3 py-3 text-sm font-bold">از فایل‌منیجر</button></div></div>}</div><div className="mt-5 flex gap-3"><button disabled={busy} onClick={()=>void register()} className="rounded-xl bg-[var(--primary)] text-white px-6 py-3 font-bold disabled:opacity-50">{busy?<><Loader2 className="inline ml-2 animate-spin" size={17}/>در حال ثبت...</>:<><Save className="inline ml-2" size={17}/>ثبت اظهار</>}</button>{decl&&<Link to={`/operations?tab=stage5&declarationId=${encodeURIComponent(decl.id)}&shipmentId=${encodeURIComponent(selected)}`} className="rounded-xl border app-border px-6 py-3 font-bold">مرحله ۴ · عملیات گمرکی</Link>}</div>{shipment&&<ShipmentStageCosts stage="STAGE_3_DECLARATION" shipmentId={shipment.id} shipment={shipment}/>}{datePickerOpen&&<JalaliDateTimePicker value={Number.isNaN(new Date(date).getTime())?new Date():new Date(date)} onChange={value=>{setDate(value.toISOString());setDatePickerOpen(false)}} onClose={()=>setDatePickerOpen(false)} allDay={datePickerAllDay} onAllDayChange={setDatePickerAllDay} language="fa"/>}
</section>}{!useCloudflare&&fileManagerPickerOpen&&<FileManagerFilePicker open={fileManagerPickerOpen} organizationId={profile?.organization_id||''} shipmentId={selected} clientId={shipment?.client_id||null} onClose={()=>setFileManagerPickerOpen(false)} onSelect={picked=>{setSelectedFileManagerFile(picked);setFile(null);setFileManagerPickerOpen(false);setMsg('سند موجود از فایل‌منیجر انتخاب شد؛ هنگام ثبت اظهار، بدون آپلود مجدد متصل می‌شود.')}}/>}</div></main>};