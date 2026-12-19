import React,{useEffect,useState} from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfPageSelector, type PdfPageSelectorItem } from '../components/PdfPageSelector';
import { PDF_PAGE_SELECTOR_UPLOADS_ENABLED } from '../lib/pdfPageSelectorFeature';
import { buildPdfPageSelection, validatePdfPageSelection, type PdfPageSelectionEntry } from '../lib/pdfPageSelection';
import {ArrowRight,Download,FileText,Loader2,Trash2,Upload} from 'lucide-react';
import {Link} from 'react-router-dom';
import {supabase} from '../lib/supabase';
import {createTelegramArchiveIdempotencyKey,downloadTelegramArchivedFile,FILE_ARCHIVE_MAX_BYTES,getDefaultClientUploadFolder,getFileArchiveDestination,uploadTelegramArchivedFile} from '../lib/fileManager';
import { isCloudflareD1AuthHost } from '../lib/recoveryHost';
import { cloudflareClientsApi } from '../lib/cloudflareClients';
import { listCloudflareFileManagerFolders, createCloudflareFileManagerUploadIdempotencyKey, uploadCloudflareFileManagerFile, downloadCloudflareFileManagerFile, saveCloudflareFileManagerPageSelection } from '../lib/cloudflareFileManager';
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();

type Client={id:string;name:string;national_id:string|null};type Doc={id:string;original_name:string;display_name:string|null;storage_path:string;mime_type:string|null;size_bytes:number|null;storage_backend?:'supabase'|'telegram';file_asset_id?:string|null;folder_id?:string|null;is_archived?:boolean;created_at:string;client_document_page_selection?:string|null;pageSelection?:PdfPageSelectionEntry[]};
type StagedClientDocument={id:string;clientId:string;file:File;pages:PdfPageSelectorItem[];pageSelection?:PdfPageSelectionEntry[];pageLoading:boolean;pageError?:string;documentName:string;tags:string[]};
const isPdfFile=(file:File)=>String(file.type||'').toLowerCase()==='application/pdf'||/\.pdf$/i.test(file.name);
const parseClientPageSelection=(value:unknown):PdfPageSelectionEntry[]=>{try{const parsed=typeof value==='string'?JSON.parse(value):value;return Array.isArray(parsed)&&parsed.length?validatePdfPageSelection(parsed,10000):[]}catch{return[]}};
const BUCKET='customs_documents';
export const ClientDocumentManagerPage:React.FC=()=>{const[clients,setClients]=useState<Client[]>([]);const[selected,setSelected]=useState('');const[docs,setDocs]=useState<Doc[]>([]);const[busy,setBusy]=useState(false);const[message,setMessage]=useState('');const[error,setError]=useState('');const[input]=useState(()=>React.createRef<HTMLInputElement>());const[pendingFiles,setPendingFiles]=useState<File[]>([]);const[documentName,setDocumentName]=useState('');const[tagInput,setTagInput]=useState('');const[stagedClientDocuments,setStagedClientDocuments]=useState<StagedClientDocument[]>([]);const[pageSelectorOpenId,setPageSelectorOpenId]=useState('');const uploadTags=[...new Set(tagInput.split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,20);
 const profile=async()=>{const{data:{user}}=await supabase.auth.getUser();if(!user)throw new Error('کاربر وارد نشده است.');const{data,error}=await supabase.from('profiles').select('organization_id').eq('id',user.id).single();if(error||!data?.organization_id)throw error||new Error('سازمان کاربر مشخص نیست.');return{user,org:data.organization_id};};
 const loadClients=async()=>{if(isCloudflareD1AuthHost()){const result=await cloudflareClientsApi.list({limit:100});setClients(result.items as Client[]);const saved=localStorage.getItem('customs_last_client');const sid=JSON.parse(saved||'null')?.id;setSelected(sid&&result.items.some((x:any)=>x.id===sid)?sid:result.items[0]?.id||'');return;}const{org}=await profile();const{data,error}=await supabase.from('clients').select('id,name,national_id').eq('organization_id',org).order('name');if(error)throw error;setClients((data||[]) as Client[]);const saved=localStorage.getItem('customs_last_client');const sid=JSON.parse(saved||'null')?.id;setSelected(sid&&data?.some((x:any)=>x.id===sid)?sid:data?.[0]?.id||'')};
 const loadDocs=async(id:string)=>{if(!id)return setDocs([]);if(isCloudflareD1AuthHost()){const response=await fetch('/api/clients/'+encodeURIComponent(id)+'/documents',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});const payload=await response.json();if(!response.ok||!payload?.ok)throw new Error(payload?.error||'دریافت مدارک صاحب کالا از D1 ناموفق بود.');setDocs((payload.items||[]).map((item:Doc)=>({...item,pageSelection:parseClientPageSelection(item.client_document_page_selection)})) as Doc[]);return;}const{data,error}=await supabase.from('customs_documents').select('id,original_name,display_name,storage_path,mime_type,size_bytes,storage_backend,file_asset_id,folder_id,is_archived,created_at').eq('client_id',id).is('shipment_id',null).eq('is_archived',false).order('created_at',{ascending:false});if(error)throw error;setDocs((data||[]) as Doc[])};
 useEffect(()=>{void loadClients().catch(e=>setError(e.message))},[]);useEffect(()=>{void loadDocs(selected).catch(e=>setError(e.message))},[selected]);
 const upload=async(files:File[],customName='')=>{
  if(!files.length||!selected)return;
  if(isCloudflareD1AuthHost()&&PDF_PAGE_SELECTOR_UPLOADS_ENABLED){
   const staged=files.map(file=>({id:crypto.randomUUID(),clientId:selected,file,pages:[],pageLoading:false,documentName:files.length===1&&customName?customName:file.name,tags:uploadTags} satisfies StagedClientDocument));
   setStagedClientDocuments(previous=>[...previous,...staged]);
   setPendingFiles([]);
   setDocumentName('');
   setError('');
   setMessage(staged.length+' فایل برای انتخاب صفحات مربوط آماده شد؛ فایل اصلی پس از تأیید کامل و بدون تغییر آرشیو خواهد شد.');
   return;
  }
  setBusy(true);setError('');setMessage('');
  let completed=0;
  try{
   if(isCloudflareD1AuthHost()){
    const folders=await listCloudflareFileManagerFolders();
    const folder=folders.folders.find(item=>item.client_id===selected&&item.folder_type==='client');
    if(!folder)throw new Error('پوشه اصلی صاحب کالا در فایل‌منیجر پیدا نشد.');
    for(const file of files){
     if(!/\.(pdf|jpe?g|png)$/i.test(file.name))throw new Error('فقط PDF/JPG/PNG قابل آپلود است.');
     if(file.size<=0||file.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('حجم هر فایل برای آرشیو تلگرام باید بین ۱ بایت تا ۲۰ مگابایت باشد.');
     const documentType='TECHNICAL_SPEC_CATALOG';
     const documentNameToSave=files.length===1&&customName?customName:file.name;
     const input={folderId:folder.id,documentType,documentName:documentNameToSave,tags:uploadTags,operationSections:[] as string[]};
     const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,input);
     await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey});
     completed++;
     setPendingFiles(previous=>previous.filter(candidate=>candidate!==file));
    }
    await loadDocs(selected);setPendingFiles([]);setDocumentName('');setTagInput('');
    setMessage(completed+' مدرک شرکت در D1 ثبت و به فایل‌منیجر متصل شد.');
    return;
   }
   const folder=await getDefaultClientUploadFolder(selected);
   const destination=await getFileArchiveDestination();
   for(const f of files){
    if(!/\.(pdf|jpe?g|png)$/i.test(f.name))throw new Error('فقط PDF/JPG/PNG قابل آپلود است.');
    if(f.size<=0||f.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('حجم هر فایل برای آرشیو قابل بازیابی تلگرام باید بین ۱ بایت تا ۲۰ مگابایت باشد.');
    const documentType='TECHNICAL_SPEC_CATALOG';
    const documentNameToSave=files.length===1&&customName?customName:f.name;
    const idempotencyKey=await createTelegramArchiveIdempotencyKey(f,{folderId:folder.id,documentType,documentName:documentNameToSave,destination});
    await uploadTelegramArchivedFile(f,{folderId:folder.id,documentType,documentName:documentNameToSave,tags:uploadTags,destination,idempotencyKey});
    completed++;setPendingFiles(previous=>previous.filter(candidate=>candidate!==f));
   }
   await loadDocs(selected);setPendingFiles([]);setDocumentName('');setTagInput('');
   setMessage(`${completed} مدرک شرکت مستقیماً در آرشیو تلگرام ذخیره شد و در پوشه صاحب کالا ثبت شد.`);
  }catch(e:any){await loadDocs(selected);setError(e?.message||'آپلود در آرشیو تلگرام ناموفق بود');if(completed)setMessage(`${completed} مدرک ذخیره شد؛ فایل‌های باقی‌مانده در صف هستند.`)}
  finally{setBusy(false)}
};

 const openClientDocumentPageSelector=async(id:string)=>{
  const staged=stagedClientDocuments.find(item=>item.id===id);
  if(!staged||!isPdfFile(staged.file)||busy)return;
  if(pageSelectorOpenId===id){setPageSelectorOpenId('');return}
  setPageSelectorOpenId(id);
  if(staged.pages.length)return;
  setStagedClientDocuments(previous=>previous.map(item=>item.id===id?{...item,pageLoading:true,pageError:undefined}:item));
  let pdf:Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>|null=null;
  try{
   pdf=await pdfjsLib.getDocument({data:new Uint8Array(await staged.file.arrayBuffer())}).promise;
   const pages:PdfPageSelectorItem[]=[];
   for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
    const page=await pdf.getPage(pageNumber);
    const originalViewport=page.getViewport({scale:1});
    const scale=Math.min(0.32,380/Math.max(originalViewport.width,originalViewport.height));
    const viewport=page.getViewport({scale});
    const canvas=globalThis.document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
    const context=canvas.getContext('2d');
    if(!context)throw new Error('امکان ساخت پیش‌نمایش صفحات PDF وجود ندارد.');
    await page.render({canvasContext:context,viewport}).promise;
    pages.push({id:id+'-page-'+pageNumber,documentId:id,pageIndex:pageNumber-1,thumbnail:canvas.toDataURL('image/jpeg',0.72),rotation:0,selected:false,label:'صفحه '+pageNumber});
    canvas.width=1;canvas.height=1;
   }
   setStagedClientDocuments(previous=>previous.map(item=>item.id===id?{...item,pages,pageLoading:false}:item));
  }catch(error){
   setStagedClientDocuments(previous=>previous.map(item=>item.id===id?{...item,pageLoading:false,pageError:error instanceof Error?error.message:'آماده‌سازی صفحات PDF ناموفق بود.'}:item));
  }finally{if(pdf)await pdf.destroy()}
 };
 const updateClientStagedPage=(stageId:string,pageId:string,patch:Partial<PdfPageSelectorItem>)=>{
  setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.id===pageId?{...page,...patch}:page)}:item));
 };
 const moveClientStagedPage=(stageId:string,index:number,offset:-1|1)=>{
  const stage=stagedClientDocuments.find(item=>item.id===stageId);if(!stage)return;
  const target=index+offset;if(target<0||target>=stage.pages.length)return;
  setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageSelection:undefined,pages:(()=>{const next=[...item.pages];const [page]=next.splice(index,1);next.splice(target,0,page);return next})()}:item));
 };
 const reorderClientStagedPage=(stageId:string,sourceIndex:number,targetIndex:number)=>{
  const stage=stagedClientDocuments.find(item=>item.id===stageId);if(!stage||sourceIndex<0||targetIndex<0||sourceIndex>=stage.pages.length||targetIndex>=stage.pages.length||sourceIndex===targetIndex)return;
  setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageSelection:undefined,pages:(()=>{const next=[...item.pages];const [page]=next.splice(sourceIndex,1);next.splice(targetIndex,0,page);return next})()}:item));
 };
 const saveClientStagedPageSelection=(stageId:string)=>{
  const stage=stagedClientDocuments.find(item=>item.id===stageId);if(!stage)return;
  const selection=buildPdfPageSelection(stage.pages);
  if(!selection.length){setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageError:'حداقل یک صفحه مرتبط را انتخاب کنید.'}:item));return}
  if(selection.length>500){setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageError:'برای هر بخش حداکثر ۵۰۰ صفحه قابل انتخاب است.'}:item));return}
  setStagedClientDocuments(previous=>previous.map(item=>item.id===stageId?{...item,pageSelection:selection,pageError:undefined}:item));
  setPageSelectorOpenId('');
 };
 const uploadStagedClientDocuments=async()=>{
  if(!stagedClientDocuments.length||!selected||busy)return;
  const wrongClient=stagedClientDocuments.find(item=>item.clientId!==selected);
  if(wrongClient){setError('شرکت انتخاب‌شده تغییر کرده است. فایل‌های آماده‌شده را لغو و برای شرکت صحیح دوباره انتخاب کنید.');return}
  const missingSelection=stagedClientDocuments.find(item=>isPdfFile(item.file)&&!item.pageSelection?.length);
  if(missingSelection){setError('برای فایل PDF «'+missingSelection.file.name+'» ابتدا صفحات مربوط به مدارک صاحب کالا را انتخاب و ثبت کنید.');setPageSelectorOpenId(missingSelection.id);return}
  setBusy(true);setError('');setMessage('در حال آرشیو فایل‌های اصلی و ثبت صفحات مرتبط در متادیتا…');
  let completed=0;const failures:string[]=[];const remaining:StagedClientDocument[]=[];
  try{
   const folders=await listCloudflareFileManagerFolders();
   const folder=folders.folders.find(item=>item.client_id===selected&&item.folder_type==='client');
   if(!folder)throw new Error('پوشه اصلی صاحب کالا در فایل‌منیجر پیدا نشد.');
   for(const staged of stagedClientDocuments){
    try{
     const file=staged.file;
     if(!/\.(pdf|jpe?g|png)$/i.test(file.name))throw new Error('فقط PDF/JPG/PNG قابل آپلود است.');
     if(file.size<=0||file.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('حجم هر فایل برای آرشیو تلگرام باید بین ۱ بایت تا ۲۰ مگابایت باشد.');
     const documentType='TECHNICAL_SPEC_CATALOG';
     const input={folderId:folder.id,documentType,documentName:staged.documentName||file.name,tags:staged.tags,operationSections:[] as string[]};
     const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,input);
     const archived=await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey});
     if(staged.pageSelection?.length)await saveCloudflareFileManagerPageSelection(archived.fileAssetId,'client-documents',staged.pageSelection);
     completed++;
    }catch(error){
     const reason=error instanceof Error?error.message:'آپلود ناموفق بود';
     failures.push(staged.file.name+': '+reason);
     remaining.push({...staged,pageError:reason});
    }
   }
   setStagedClientDocuments(remaining);setPageSelectorOpenId('');
   await loadDocs(selected);
   setTagInput('');
   setMessage(completed+' فایل اصلی با تمام صفحات در فایل‌منیجر و آرشیو تلگرام حفظ شد؛ '+completed+' مدرک شرکت ثبت شد.'+(failures.length?' موارد نیازمند تلاش مجدد: '+failures.join('؛ '):''));
  }catch(error){setError(error instanceof Error?error.message:'آپلود مدارک شرکت ناموفق بود.')}
  finally{setBusy(false)}
 };

 const download=async(d:Doc)=>{
  if(isCloudflareD1AuthHost()&&d.storage_backend==='telegram'&&d.file_asset_id){
   try{
    const blob=await downloadCloudflareFileManagerFile(d.file_asset_id);
    const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=d.original_name||'document';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),2000);
   }catch(e:any){setError(e?.message||'دریافت فایل از آرشیو ناموفق بود')}
   return;
  }
  if(d.storage_backend==='telegram'&&d.file_asset_id){
   try{const blob=await downloadTelegramArchivedFile(d.file_asset_id);const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=d.original_name;a.click();window.setTimeout(()=>URL.revokeObjectURL(u),2000)}catch(e:any){setError(e?.message||'دریافت فایل تلگرام ناموفق بود')}
   return;
  }
  const{data,error}=await supabase.storage.from(BUCKET).download(d.storage_path);
  if(error)return setError(error.message);
  const u=URL.createObjectURL(data);const a=document.createElement('a');a.href=u;a.download=d.original_name;a.click();window.setTimeout(()=>URL.revokeObjectURL(u),2000)
 };
 const remove=async(d:Doc)=>{
  const telegram=d.storage_backend==='telegram'&&Boolean(d.file_asset_id);
  const prompt=telegram?`مدرک «${d.original_name}» از فهرست فعال بایگانی شود؟ نسخه اصلی در آرشیو تلگرام حذف نخواهد شد.`:`مدرک «${d.original_name}» حذف شود؟`;
  if(!window.confirm(prompt))return;
  setBusy(true);setError('');setMessage('');
  try{
   if(isCloudflareD1AuthHost()){
    const response=await fetch('/api/clients/'+encodeURIComponent(selected)+'/documents/'+encodeURIComponent(d.id)+'/archive',{method:'POST',credentials:'same-origin',cache:'no-store'});
    const payload=await response.json();if(!response.ok||!payload?.ok)throw new Error(payload?.error||'بایگانی مدرک در D1 ناموفق بود.');
    setMessage('مدرک از فهرست فعال بایگانی شد؛ نسخه آرشیوی حفظ شد.');
   }else if(telegram){
    const{data:{user},error:userError}=await supabase.auth.getUser();if(userError||!user)throw userError||new Error('کاربر وارد نشده است.');
    const{error}=await supabase.from('customs_documents').update({is_archived:true,archived_at:new Date().toISOString(),archived_by:user.id,archive_reason:'Archived from client document manager'}).eq('id',d.id).eq('client_id',selected);if(error)throw error;
    setMessage('مدرک از فهرست فعال بایگانی شد؛ نسخه اصلی در آرشیو تلگرام باقی مانده است.');
   }else{
    await supabase.storage.from(BUCKET).remove([d.storage_path]);const{error}=await supabase.from('customs_documents').delete().eq('id',d.id);if(error)throw error;
   }
   await loadDocs(selected);
  }catch(e:any){setError(e.message||'عملیات روی مدرک ناموفق بود')}finally{setBusy(false)}
 };
 const client=clients.find(x=>x.id===selected);return <main dir="rtl" className="min-h-screen p-5 md:p-8" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-6xl mx-auto space-y-5"><header className="flex items-center justify-between"><div><div className="text-xs app-muted">فایل منیجر</div><h1 className="text-2xl font-black">مدارک شرکت‌ها</h1><p className="text-sm app-muted mt-1">مدارک ثابت هر شرکت برای مراجعه و استفاده در زمان نیاز.</p></div><Link to="/clients" className="px-4 py-2 rounded-xl border app-border bg-[var(--surface)] text-sm"><ArrowRight className="inline ml-1" size={15}/>صاحبان کالا</Link></header>{error&&<div className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm">{error}</div>}{message&&<div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm">{message}</div>}<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><label className="text-sm font-bold">شرکت</label><select value={selected} onChange={e=>setSelected(e.target.value)} className="mt-2 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3">{clients.map(c=><option key={c.id} value={c.id}>{c.name} — {c.national_id||'بدون شناسه ملی'}</option>)}</select>{client&&<div className="mt-3 text-xs app-muted">مدارک اختصاصی: {client.name}</div>}</section><section className="rounded-2xl border app-border bg-[var(--surface)] overflow-hidden"><div className="p-5 border-b app-border flex items-center justify-between"><h2 className="font-black">مدارک شرکت</h2><button disabled={!selected||busy} onClick={()=>input.current?.click()} className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white font-bold"><Upload size={15} className="inline ml-2"/>انتخاب فایل</button><input ref={input} hidden type="file" multiple accept="application/pdf,image/jpeg,image/png" onChange={e=>{setPendingFiles(Array.from(e.target.files||[]));setDocumentName('');e.currentTarget.value=''}}/></div>{pendingFiles.length>0&&<div className="mx-5 mb-4 rounded-2xl border app-border bg-[var(--surface-2)] p-3"><div className="flex flex-col md:flex-row md:items-end gap-3"><div className="flex-1 min-w-0"><div className="text-xs font-bold">{pendingFiles.length} فایل انتخاب شده</div><div className="text-[11px] app-muted mt-1 truncate">{pendingFiles.map(f=>f.name).join('، ')}</div></div>{pendingFiles.length===1&&<label className="flex-1 min-w-0"><span className="text-xs font-bold">نام سند (اختیاری)</span><input value={documentName} onChange={e=>setDocumentName(e.target.value)} placeholder="مثلاً: کارت بازرگانی" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface)] p-3"/><span className="text-[10px] app-muted mt-1 block">خالی بگذارید تا نام اصلی فایل ثبت شود.</span></label>}<div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>void upload(pendingFiles,documentName.trim())} className="px-4 py-3 rounded-xl bg-[var(--primary)] text-white font-bold">آپلود و ثبت</button><button type="button" disabled={busy} onClick={()=>{setPendingFiles([]);setDocumentName('')}} className="px-4 py-3 rounded-xl border app-border">لغو</button></div></div><label className="mt-3 block"><span className="mb-1 block text-xs font-bold app-muted">برچسب‌های مدرک (با ویرگول جدا کنید)</span><input value={tagInput} onChange={e=>setTagInput(e.target.value)} disabled={busy} placeholder="مثلاً: کارت بازرگانی، کاتالوگ، مجوز" className="w-full rounded-xl border app-border bg-[var(--surface)] px-3 py-2 text-sm"/><span className="mt-1 block text-[10px] app-muted">حداکثر ۲۰ برچسب؛ در جست‌وجوی فایل‌منیجر قابل یافتن است.</span></label></div>}{PDF_PAGE_SELECTOR_UPLOADS_ENABLED&&isCloudflareD1AuthHost()&&stagedClientDocuments.length>0&&<section className="rounded-2xl border border-blue-500/30 bg-[var(--surface)] p-4 space-y-3">
 <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-black text-sm">فایل‌های آمادهٔ مدارک صاحب کالا</h3><p className="mt-1 text-xs app-muted">برای هر PDF، صفحات مربوط به این بخش را انتخاب کنید. فایل اصلی با همهٔ صفحات در آرشیو باقی می‌ماند.</p></div><span className="rounded-lg bg-blue-500/10 px-3 py-1 text-xs font-bold">{stagedClientDocuments.length} فایل</span></div>
 <div className="space-y-3">{stagedClientDocuments.map(stage=><article key={stage.id} className="rounded-xl border app-border bg-[var(--surface-2)] p-3 space-y-2">
  <div className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-1 break-all text-sm">{stage.file.name}</b><span className="text-[11px] app-muted">{Math.round(stage.file.size/1024)} KB</span>
   {isPdfFile(stage.file)&&<button type="button" disabled={busy||stage.pageLoading} onClick={()=>void openClientDocumentPageSelector(stage.id)} className="rounded-lg border border-blue-500/40 px-3 py-2 text-xs font-bold text-blue-600 disabled:opacity-40">{pageSelectorOpenId===stage.id?'بستن انتخاب صفحات':stage.pageSelection?.length?'تغییر صفحات ('+stage.pageSelection.length+')':'انتخاب صفحات مربوط'}</button>}
   <button type="button" disabled={busy} onClick={()=>{setStagedClientDocuments(previous=>previous.filter(item=>item.id!==stage.id));if(pageSelectorOpenId===stage.id)setPageSelectorOpenId('')}} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">حذف از فهرست</button>
  </div>
  {stage.pageSelection?.length>0&&<div className="text-[11px] text-emerald-700 dark:text-emerald-300">صفحات ثبت‌شده برای مدارک صاحب کالا: {stage.pageSelection.map(page=>page.pageNumber).join('، ')}</div>}
  {stage.pageError&&<div role="alert" className="rounded-lg bg-rose-500/10 p-2 text-xs text-rose-600">{stage.pageError}</div>}
  {pageSelectorOpenId===stage.id&&<div className="space-y-2 rounded-xl border border-blue-500/30 p-3">
   {stage.pageLoading&&<div className="flex items-center gap-2 text-xs text-blue-600"><Loader2 size={15} className="animate-spin"/>در حال ساخت پیش‌نمایش صفحات PDF…</div>}
   {!stage.pageLoading&&stage.pages.length>0&&<PdfPageSelector
    pages={stage.pages}
    busy={busy||stage.pageLoading}
    documents={[{id:stage.id,file:stage.file}]}
    onToggleSelection={id=>setStagedClientDocuments(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.id===id?{...page,selected:!page.selected}:page)}:item))}
    onChangeLabel={(id,label)=>updateClientStagedPage(stage.id,id,{label})}
    onMovePage={(index,offset)=>moveClientStagedPage(stage.id,index,offset)}
    onReorderPage={(sourceIndex,targetIndex)=>reorderClientStagedPage(stage.id,sourceIndex,targetIndex)}
    onRequestAddFiles={()=>input.current?.click()}
   />}
   <div className="flex flex-wrap items-center gap-2">
    <button type="button" disabled={stage.pageLoading||!stage.pages.length} onClick={()=>setStagedClientDocuments(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>({...page,selected:true}))}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">انتخاب همه</button>
    <button type="button" disabled={stage.pageLoading||!stage.pages.length} onClick={()=>setStagedClientDocuments(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>({...page,selected:false}))}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">پاک‌کردن انتخاب</button>
    <button type="button" disabled={stage.pageLoading||!stage.pages.some(page=>page.selected)} onClick={()=>setStagedClientDocuments(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.selected?{...page,rotation:(page.rotation+90)%360}:page)}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">چرخش ۹۰ درجهٔ انتخاب‌شده‌ها</button>
    <span className="text-xs app-muted">انتخاب فعلی: {stage.pages.filter(page=>page.selected).length} صفحه</span>
    <button type="button" disabled={stage.pageLoading||!stage.pages.some(page=>page.selected)} onClick={()=>saveClientStagedPageSelection(stage.id)} className="mr-auto rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-40">ثبت صفحات مربوط</button>
   </div>
  </div>}
 </article>)}</div>
 <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={()=>{setStagedClientDocuments([]);setPageSelectorOpenId('')}} className="rounded-lg border app-border px-4 py-2 text-xs disabled:opacity-40">لغو همه</button><button type="button" disabled={busy||stagedClientDocuments.some(stage=>isPdfFile(stage.file)&&!stage.pageSelection?.length)} onClick={()=>void uploadStagedClientDocuments()} className="rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40">{busy?<><Loader2 size={15} className="inline ml-2 animate-spin"/>در حال آرشیو…</>:'آرشیو فایل‌های اصلی و ثبت صفحات'}</button></div>
</section>}{docs.length===0?<div className="p-8 text-center app-muted">هنوز مدرکی برای این شرکت ثبت نشده است.</div>:<div>{docs.map(d=><div key={d.id} className="flex items-center justify-between gap-3 p-4 border-b app-border"><div className="flex items-center gap-3 min-w-0"><FileText size={19}/><div className="min-w-0"><div className="font-semibold truncate">{d.display_name||d.original_name}</div><div className="text-xs app-muted">{new Date(d.created_at).toLocaleDateString('fa-IR')}{d.pageSelection?.length>0&&<span className="mr-2 text-[10px] text-blue-600 dark:text-blue-300">· صفحات مرتبط: {d.pageSelection.map(page=>page.pageNumber).join('، ')}</span>}</div></div></div><div className="flex gap-2"><button onClick={()=>void download(d)} className="p-2 rounded-lg border app-border" title="دانلود"><Download size={16}/></button><button onClick={()=>void remove(d)} disabled={busy} className="p-2 rounded-lg border border-red-400/40 text-red-500" title={d.storage_backend==="telegram" ? "بایگانی از فهرست فعال" : "حذف"}><Trash2 size={16}/></button></div></div>)}</div>}</section></div></main>};
