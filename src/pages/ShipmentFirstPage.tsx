import React,{useEffect,useState}from'react';
import{CheckCircle2,Download,ExternalLink,Eye,FileText,Loader2,Plus,RefreshCw,Save,ShieldCheck,Ship,Sparkles,Upload}from'lucide-react';
import{Link,useNavigate,useSearchParams}from'react-router-dom';
import { createAppFileTransfer, consumeAppFileTransferWithContext } from '../lib/appFileTransfer';
import{supabase}from'../lib/supabase';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdfPageEvidenceIndex, findPdfFieldEvidence, type PdfEvidenceTextItem } from '../lib/preDeclarationPdfEvidence';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
pdfjsLib.GlobalWorkerOptions.workerSrc=workerUrl;
import{useAuth}from'../context/AuthContext';
import{isCloudflareD1AuthHost}from'../lib/recoveryHost';
import { setCloudflareShipmentShipPass } from '../lib/cloudflareShipmentPass';
import { useAutosavedDraft, formDraftKey } from '../hooks/useAutosavedDraft';
import { FormDraftIndicator } from '../components/FormDraftIndicator';
import{buildShipmentDisplayName}from'../lib/displayNames';
import {ShipmentStageCosts} from '../features/finance/ShipmentStageCosts';
import {AddReminderButton} from '../features/reminders/AddReminderButton';
import { downloadTelegramArchivedFile, FILE_ARCHIVE_MAX_BYTES, getDefaultShipmentUploadFolder } from '../lib/fileManager';
import { safeStorageFilename } from '../lib/safeStorageFilename';
import { listCloudflareFileManagerFolders, createCloudflareFileManagerUploadIdempotencyKey, uploadCloudflareFileManagerFile } from '../lib/cloudflareFileManager';
import { assignBillOfLadingDocument } from '../lib/shipmentBillOfLadingSelection';
import { createBillOfLadingPagesPdf } from '../lib/shipmentBillOfLadingPages';
import { readOwnerBillOfLadingFlag, writeOwnerBillOfLadingFlag } from '../lib/ownerBillOfLadingRuntimeFlag';

type Vessel={id:string;name:string;imo_number?:string|null;flag_code?:string|null;shipping_line_id?:string|null};type ShippingLine={id:string;name:string;name_fa?:string|null};type RegistrationOrderOption={id:string;order_number:string;client_id:string|null;is_closed:boolean;currency:string|null;value_amount:number|null;net_weight_kg:number|null;case_id:string|null};type ShipmentCaseRef={id:string;registration_order_no:string|null};
type Office={id:string;code:string;name:string;city:string;is_active:boolean};type Row={id:string;registration_order_id:string|null;client_id:string|null;vessel_id:string|null;customs_office_id:string|null;shipping_line:string|null;bill_of_lading_no:string|null;bill_of_lading_year:number|null;voyage_no:string|null;origin_port:string|null;destination_port:string|null;cargo_count:number|null;cargo_count_unit:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;current_status:string;current_location:string|null;display_name:string|null;case_id:string|null;transport_documents_status:'not_ready'|'ready';release_invoice_payment_status:'unpaid'|'paid';ship_passed:boolean;ship_passed_at:string|null;ship_passed_by:string|null};
type Form={ownerId:string;registrationOrderId:string;shippingLine:string;billOfLading:string;year:string;voyage:string;vessel:string;imo:string;flag:string;originPort:string;destinationPort:string;count:string;unit:string;net:string;gross:string;status:string;location:string;transportDocumentsStatus:'not_ready'|'ready';releaseInvoicePaymentStatus:'unpaid'|'paid'};
const SHIPMENT_UPLOAD_DOCUMENT_TYPES=[
 ['OTHER','سایر اسناد'],['BILL_OF_LADING','بارنامه'],['PROFORMA_INVOICE','پروفرما'],
 ['COMMERCIAL_INVOICE','فاکتور تجاری'],['PACKING_LIST','پکینگ لیست'],['DELIVERY_ORDER','ترخیصیه'],
 ['WAREHOUSE_RECEIPT','قبض انبار'],['IMPORT_LICENSE','مجوز ثبت سفارش'],['CERTIFICATE_OF_ORIGIN','گواهی مبدأ'],
 ['INSPECTION_CERTIFICATE','گواهی بازرسی'],['INSURANCE_POLICY','بیمه‌نامه'],['SATA_PAYMENT_DOC','مدرک ساتا'],
 ['TECHNICAL_SPEC_CATALOG','کاتالوگ فنی'],['POWER_OF_ATTORNEY','وکالت‌نامه'],['CUSTOMS_DECLARATION_PRINT','اظهارنامه گمرکی'],
] as const;
const SHIPMENT_OPERATION_SECTIONS=[
 ['evaluation','ارزیابی'],['expertise','کارشناسی و مجوزها'],['cashier','صندوق'],
 ['loading_permit','مجوز بارگیری'],['exit','درب خروج'],['port_charges','عوارض بندری'],
] as const;
type Doc={id:string;document_name:string;original_file_name:string;storage_path:string;mime_type:string;file_size_bytes:number;storage_backend?:'supabase'|'telegram';file_asset_id?:string|null;folder_id?:string|null;telegram_archive_requested?:boolean;created_at:string};
type ShipmentFieldSourcePreview={image:string;quote:string;documentName:string;pageNumber:number;fieldLabel:string};type PendingShipmentDocument={id:string;name:string;displayName:string;documentType:string;tags:string[];operationSections:string[];mimeType:string;sizeBytes:number;pageCount:number;file:File;previewUrl:string;storagePath?:string;uploadStatus:'uploading'|'ready'|'failed';uploadError?:string;uploadedBy:string;extractedFields?:Record<string,string>;billOfLadingAutoAssigned?:boolean;billOfLadingPreviousDocumentType?:string;billOfLadingPreviousDisplayName?:string;isOriginalSource?:boolean;sourceDocumentId?:string;sourcePageNumbers?:number[]};
type ShipmentPdfPageThumbnail={pageNumber:number;src:string};
const empty:Form={ownerId:'',registrationOrderId:'',shippingLine:'',billOfLading:'',year:String(new Date().getFullYear()),voyage:'',vessel:'',imo:'',flag:'',originPort:'',destinationPort:'',count:'',unit:'رول',net:'',gross:'',status:'draft',location:'',transportDocumentsStatus:'not_ready',releaseInvoicePaymentStatus:'unpaid'};
const digits=(v:string)=>v.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const num=(v:string)=>{const n=Number(digits(v).replace(/[٬,]/g,''));return Number.isFinite(n)?n:null};
const same=(a:string,b:string)=>String(a||'').trim().localeCompare(String(b||'').trim(),'fa',{sensitivity:'base'})===0;
const sameShipmentUniqueKey=(row:Pick<Row,'id'|'shipping_line'|'bill_of_lading_no'|'bill_of_lading_year'>,form:Form,selectedId:string)=>{
 const billOfLading=form.billOfLading.trim(),shippingLine=form.shippingLine.trim(),year=num(form.year);
 return !!billOfLading&&!!shippingLine&&year!==null&&row.id!==selectedId&&
  String(row.shipping_line||'').trim().toLowerCase()===shippingLine.toLowerCase()&&
  String(row.bill_of_lading_no||'').trim().toLowerCase()===billOfLading.toLowerCase()&&
  row.bill_of_lading_year===year;
};
const SHIPMENT_ROW_SELECT='id,registration_order_id,client_id,vessel_id,shipping_line,bill_of_lading_no,bill_of_lading_year,voyage_no,origin_port,destination_port,cargo_count,cargo_count_unit,net_weight_kg,gross_weight_kg,current_status,current_location,display_name,case_id,customs_office_id,transport_documents_status,release_invoice_payment_status,ship_passed,ship_passed_at,ship_passed_by';
const statuses=[['draft','پیش‌نویس'],['booking_confirmed','تأیید رزرو'],['loading','در حال بارگیری'],['loaded','بارگیری کامل'],['departed','حرکت'],['in_transit','در مسیر'],['approaching_destination','نزدیک مقصد'],['anchorage','لنگرگاه'],['berthing','پهلوگیری'],['discharging','در حال تخلیه'],['discharged','تخلیه کامل'],['completed','تکمیل'],['delayed','تأخیر'],['cancelled','لغو']];
const fileToBase64=async(file:File)=>{const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary)};
const BUCKET='customs_documents';

export const ShipmentFirstPage:React.FC=()=>{
 const{profile}=useAuth();
 const navigate=useNavigate();
 const[searchParams,setSearchParams]=useSearchParams();
 const requestedShipmentId=searchParams.get('shipmentId');
 const incomingShipmentFileTransferId=searchParams.get('shipmentFileTransfer');
 const handledShipmentFileTransfers=React.useRef(new Set<string>());
 const preselectedShipmentId=React.useRef('');
 const[clients,setClients]=useState<any[]>([]),[vessels,setVessels]=useState<Vessel[]>([]),[lines,setLines]=useState<ShippingLine[]>([]),[rows,setRows]=useState<Row[]>([]),[registrationOrders,setRegistrationOrders]=useState<RegistrationOrderOption[]>([]),[shipmentCases,setShipmentCases]=useState<ShipmentCaseRef[]>([]),[docs,setDocs]=useState<Doc[]>([]),[customsOffices,setCustomsOffices]=useState<Office[]>([]);const[uploadTagInput,setUploadTagInput]=useState('');const uploadTags=[...new Set(uploadTagInput.split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,20);
 const[selected,setSelected]=useState(''),[form,setForm]=useState<Form>(empty),[busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[message,setMessage]=useState('');
  const[duplicateShipment,setDuplicateShipment]=useState<Row|null>(null);
 const[aiProvider,setAiProvider]=useState<'cloudflare'|'groq'|'openai'|'gemini'>('cloudflare'),[aiProviderChosen,setAiProviderChosen]=useState(false);
 const aiProviderPreferenceKey=profile?.id?'customs-os:shipment-ai-provider:'+profile.id:'';
 useEffect(()=>{if(!aiProviderPreferenceKey)return;try{const saved=window.localStorage.getItem(aiProviderPreferenceKey);if(saved==='cloudflare'||saved==='groq'||saved==='grok'||saved==='openai'||saved==='gemini'){setAiProvider(saved==='grok'?'groq':saved);setAiProviderChosen(true);}else{setAiProvider('cloudflare');setAiProviderChosen(false);}}catch{setAiProvider('cloudflare');setAiProviderChosen(false);}},[aiProviderPreferenceKey]);
 useEffect(()=>{if(!aiProviderPreferenceKey||!aiProviderChosen)return;try{window.localStorage.setItem(aiProviderPreferenceKey,aiProvider);}catch{setMessage('انتخاب ارائه‌دهنده برای این مرورگر ذخیره نشد؛ برای ادامه، ارائه‌دهنده را دوباره انتخاب کن.');}},[aiProviderPreferenceKey,aiProvider,aiProviderChosen]);
 const[pendingDocuments,setPendingDocuments]=useState<PendingShipmentDocument[]>([]),[selectedBillOfLadingId,setSelectedBillOfLadingId]=useState(''),[extractingBillOfLadingId,setExtractingBillOfLadingId]=useState(''),[previewBillOfLadingId,setPreviewBillOfLadingId]=useState(''),[previewBillOfLadingUrl,setPreviewBillOfLadingUrl]=useState('');
 const[pageSelectionDocumentId,setPageSelectionDocumentId]=useState(''),[pageSelectionThumbnails,setPageSelectionThumbnails]=useState<ShipmentPdfPageThumbnail[]>([]),[selectedPdfPageNumbers,setSelectedPdfPageNumbers]=useState<number[]>([]),[pageSelectionLoading,setPageSelectionLoading]=useState(false),[creatingBillOfLadingPages,setCreatingBillOfLadingPages]=useState(false);const[shipmentFieldSourcePreview,setShipmentFieldSourcePreview]=useState<ShipmentFieldSourcePreview|null>(null),[shipmentFieldSourceLoading,setShipmentFieldSourceLoading]=useState(false);
 const hasPendingUploads=pendingDocuments.some(document=>document.uploadStatus==='uploading');
 const shipmentFileInput=React.useRef<HTMLInputElement|null>(null);
 const isBillOfLadingFlagOwner=profile?.role==='owner'&&isCloudflareD1AuthHost();
 const [ownerRuntimeBillOfLadingEnabled,setOwnerRuntimeBillOfLadingEnabled]=useState(false);
 const billOfLadingAutoLabelEnabled=isBillOfLadingFlagOwner&&ownerRuntimeBillOfLadingEnabled;
 useEffect(()=>{
  if(!isBillOfLadingFlagOwner||!profile?.id){setOwnerRuntimeBillOfLadingEnabled(false);return;}
  const params=new URLSearchParams(window.location.search);
  const requestedFlag=params.get('flag');
  if(requestedFlag==='bol-autolabel'||requestedFlag==='off'){
   const enabled=requestedFlag==='bol-autolabel';
   writeOwnerBillOfLadingFlag(window.localStorage,profile.id,enabled);
   params.delete('flag');
   const nextQuery=params.toString();
   window.history.replaceState(window.history.state,'',window.location.pathname+(nextQuery?'?'+nextQuery:'')+window.location.hash);
  }
  setOwnerRuntimeBillOfLadingEnabled(readOwnerBillOfLadingFlag(window.localStorage,profile.id));
 },[isBillOfLadingFlagOwner,profile?.id]);
 const setOwnerBillOfLadingRuntimeFlag=(enabled:boolean)=>{
  if(!isBillOfLadingFlagOwner||!profile?.id)return;
  writeOwnerBillOfLadingFlag(window.localStorage,profile.id,enabled);
  setOwnerRuntimeBillOfLadingEnabled(enabled);
 };
 const extractBillOfLadingRef=React.useRef<(document:PendingShipmentDocument,provider?:'cloudflare'|'groq'|'openai'|'gemini')=>void>(()=>undefined);
 const selectBillOfLadingDocument=(documentId:string)=>{
  const selectedDocument=pendingDocuments.find(item=>item.id===documentId);
  if(!selectedDocument)return;
  if(selectedDocument.isOriginalSource&&selectedDocument.pageCount>1){openShipmentPdfPageSelection(selectedDocument);return;}
  const updated=assignBillOfLadingDocument(pendingDocuments,selectedBillOfLadingId,documentId);
  setPendingDocuments(updated);
  setSelectedBillOfLadingId(documentId);
  const next=updated.find(item=>item.id===documentId);
  if(next&&billOfLadingAutoLabelEnabled&&aiProviderChosen){setMessage('بارنامه انتخاب شد؛ تحلیل خودکار با ارائه‌دهندهٔ انتخاب‌شده آغاز شد.');extractBillOfLadingRef.current(next);}
  else if(next)setMessage('بارنامه انتخاب شد. برای تحلیل، ارائه‌دهنده را انتخاب کن و دکمهٔ «تحلیل بارنامه با هوش مصنوعی» را بزن.');
 };
  const formDraft=useAutosavedDraft(
  formDraftKey(profile?.id,`shipment-first:${profile?.organization_id||''}`,profile?.organization_id),
  {selected,form},
  (draft:{selected?:string;form?:Form})=>{
   setSelected(draft.selected||'');
   setForm({...empty,...(draft.form||{})});
  },
 );
const set=(k:keyof Form,v:string)=>{setForm(p=>({...p,[k]:v,...(k==='ownerId'?{registrationOrderId:''}:{})}));if(k==='shippingLine'||k==='billOfLading'||k==='year')setDuplicateShipment(null)};
 const registrationOrderForShipment=React.useCallback((row:Row)=>{const legacyNo=shipmentCases.find(item=>item.id===row.case_id)?.registration_order_no;return registrationOrders.find(order=>order.id===row.registration_order_id)||registrationOrders.find(order=>order.case_id===row.case_id)||registrationOrders.find(order=>order.order_number===legacyNo)},[shipmentCases,registrationOrders]);
 const ensureFreshSession=async()=>{
  const{data:{session},error:sessionError}=await supabase.auth.getSession();
  if(sessionError){
   console.error('[ShipmentFirstPage] session lookup failed:',sessionError);
   throw new Error('بررسی نشست ورود ناموفق بود. یک‌بار دوباره وارد شوید؛ پیش‌نویس فرم پاک نمی‌شود.');
  }
  if(!session?.user||session.user.id!==profile?.id){
   throw new Error('نشست ورود معتبر نیست یا منقضی شده است. دوباره وارد شوید؛ پیش‌نویس فرم روی همین مرورگر باقی می‌ماند.');
  }
  // Refresh before the first database write when the access token is expired
  // or close to expiry, avoiding a partial shipment workflow caused by JWT 401s.
  if(!session.expires_at||session.expires_at<=Math.floor(Date.now()/1000)+180){
   const{data,error:refreshError}=await supabase.auth.refreshSession();
   if(refreshError||!data.session?.access_token||data.session.user.id!==profile.id){
    console.error('[ShipmentFirstPage] session refresh failed:',refreshError);
    throw new Error('تمدید نشست ورود انجام نشد. دوباره وارد شوید و سپس ذخیره را بزنید؛ اطلاعات فرم حذف نمی‌شود.');
   }
  }
 };
 const loadDocs=async(id:string)=>{
  if(!id){setDocs([]);return}
  if(isCloudflareD1AuthHost()){
   try{
    const response=await fetch('/api/shipments/'+encodeURIComponent(id)+'/documents',{credentials:'same-origin',cache:'no-store'});
    const payload=await response.json() as {ok?:boolean;items?:Doc[];error?:string};
    if(!response.ok||!payload.ok)throw new Error(payload.error||'دریافت اسناد محموله ناموفق بود.');
    setDocs((payload.items||[]) as Doc[]);
   }catch(error:any){setMessage(error?.message||'دریافت اسناد محموله ناموفق بود.');}
   return;
  }
  const{data,error}=await supabase.from('shipment_documents').select('id,document_name,original_file_name,storage_path,mime_type,file_size_bytes,storage_backend,file_asset_id,folder_id,telegram_archive_requested,created_at').eq('shipment_id',id).order('created_at',{ascending:false});
  if(error){setMessage(error.message);return} setDocs((data||[]) as Doc[]);
 };
 const load=async()=>{
  if(!profile?.organization_id)return;
  setBusy(true);setMessage('');
  try{
   if(isCloudflareD1AuthHost()){
    const response=await fetch('/api/shipments/bootstrap',{credentials:'same-origin',cache:'no-store'});
    const payload=await response.json() as {ok?:boolean;error?:string;clients?:unknown[];shipments?:unknown[];vessels?:unknown[];shippingLines?:unknown[];registrationOrders?:unknown[];cases?:unknown[];customsOffices?:unknown[]};
    if(!response.ok||!payload.ok)throw new Error(payload.error||'دریافت اطلاعات محموله‌ها از D1 ناموفق بود.');
    setClients(payload.clients||[]);
    setRows((payload.shipments||[]) as never[]);
    setVessels((payload.vessels||[]) as never[]);
    setLines((payload.shippingLines||[]) as never[]);
    setRegistrationOrders((payload.registrationOrders||[]) as never[]);
    setShipmentCases((payload.cases||[]) as never[]);
    setCustomsOffices((payload.customsOffices||[]) as never[]);
    return;
   }
   const[{data:c,error:ce},{data:s,error:se},{data:v,error:ve},{data:l,error:le}]=await Promise.all([
    supabase.from('clients').select('id,name,national_id').eq('organization_id',profile.organization_id).order('name'),
     supabase.from('shipments').select(SHIPMENT_ROW_SELECT).eq('organization_id',profile.organization_id).order('created_at',{ascending:false}),
    supabase.from('vessels').select('id,name,imo_number,flag_code,shipping_line_id').eq('organization_id',profile.organization_id).order('name'),supabase.from('shipping_lines').select('id,name,name_fa').order('name')
   ]);
   if(ce||se||ve)throw ce||se||ve;
   setClients(c||[]);setVessels((v||[])as Vessel[]);setRows((s||[])as Row[]);setLines((l||[])as ShippingLine[]);const[{data:orderRows,error:orderError},{data:caseRows,error:caseError}]=await Promise.all([supabase.from('registration_orders').select('id,order_number,client_id,is_closed,currency,value_amount,net_weight_kg,case_id').eq('organization_id',profile.organization_id).order('created_at',{ascending:false}),supabase.from('cases').select('id,registration_order_no').eq('organization_id',profile.organization_id)]);if(orderError||caseError)throw orderError||caseError;setRegistrationOrders((orderRows||[]) as RegistrationOrderOption[]);setShipmentCases((caseRows||[]) as ShipmentCaseRef[]);const{data:offices,error:oe}=await supabase.from('customs_offices').select('id,code,name,city,is_active').order('name');if(oe)throw oe;setCustomsOffices((offices||[]) as Office[]);
  }catch(e:any){setMessage(e?.message||'خطا در دریافت اطلاعات')}finally{setBusy(false)}
 };
 useEffect(()=>{void load()},[profile?.organization_id]);
 useEffect(()=>{void loadDocs(selected)},[selected]);
 const chooseLine=(name:string)=>{set('shippingLine',name);const line=lines.find(x=>same(x.name,name)||same(x.name_fa||'',name));if(line&&!form.vessel){const v=vessels.find(x=>x.shipping_line_id===line.id);if(v){set('vessel',v.name);set('imo',v.imo_number||'');set('flag',v.flag_code||'')}}};
 const chooseVessel=(name:string)=>{set('vessel',name);const v=vessels.find(x=>same(x.name,name));if(v){set('imo',v.imo_number||'');set('flag',v.flag_code||'')}};
const reset=()=>{formDraft.clearDraft(true,{selected:'',form:empty});setSelected('');setForm(empty);setDuplicateShipment(null);setDocs([]);setMessage(pendingDocuments.length?'فرم محموله جدید آماده شد؛ فایل‌های بارگذاری‌شده برای اتصال به محموله بعدی حفظ شدند.':'محموله جدید آماده ثبت است.')};
const edit=React.useCallback((r:Row)=>{const v=vessels.find(x=>x.id===r.vessel_id);const linkedOrder=registrationOrderForShipment(r);setDuplicateShipment(null);setSelected(r.id);setForm({ownerId:r.client_id||'',registrationOrderId:linkedOrder?.id||'',shippingLine:r.shipping_line||'',billOfLading:r.bill_of_lading_no||'',year:String(r.bill_of_lading_year||new Date().getFullYear()),voyage:r.voyage_no||'',vessel:v?.name||'',imo:v?.imo_number||'',flag:v?.flag_code||'',originPort:r.origin_port||'',destinationPort:r.destination_port||'',count:r.cargo_count==null?'':String(r.cargo_count),unit:r.cargo_count_unit||'رول',net:r.net_weight_kg==null?'':String(r.net_weight_kg),gross:r.gross_weight_kg==null?'':String(r.gross_weight_kg),status:r.current_status||'draft',location:r.current_location||'',transportDocumentsStatus:r.transport_documents_status||'not_ready',releaseInvoicePaymentStatus:r.release_invoice_payment_status||'unpaid'});setMessage('محموله برای مدیریت انتخاب شد.')},[vessels,registrationOrderForShipment]);
 useEffect(()=>{if(!requestedShipmentId||preselectedShipmentId.current===requestedShipmentId)return;const requested=rows.find(row=>row.id===requestedShipmentId);if(!requested)return;preselectedShipmentId.current=requestedShipmentId;edit(requested)},[requestedShipmentId,rows,edit]);
 const ensureVessel=async()=>{
  const name=form.vessel.trim();if(!name)throw new Error('نام کشتی الزامی است.');
  const found=vessels.find(v=>same(v.name,name));if(found)return found;
  const line=lines.find(x=>same(x.name,form.shippingLine)||same(x.name_fa||'',form.shippingLine));
  const imo=digits(form.imo).replace(/\D/g,'');if(imo&&!/^\d{7}$/.test(imo))throw new Error('IMO باید ۷ رقم باشد.');
  const{data,error}=await supabase.from('vessels').insert({organization_id:profile?.organization_id,name,imo_number:imo||null,flag_code:form.flag.toUpperCase()||null,shipping_line_id:line?.id||null}).select('id,name,imo_number,flag_code,shipping_line_id').single();
  if(error)throw error;setVessels(p=>[...p,data as Vessel]);return data as Vessel;
 };
 const storePendingShipmentDocument=async(document:PendingShipmentDocument)=>{
  setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,uploadStatus:'uploading',uploadError:undefined}:item));
  try{
   if(!profile?.organization_id||!profile.id)throw new Error('اطلاعات کاربر برای ذخیره فایل آماده نیست؛ دوباره وارد شوید.');
   if(document.sizeBytes<=0||document.sizeBytes>FILE_ARCHIVE_MAX_BYTES)
    throw new Error('برای اینکه فایل بعداً در تلگرام قابل بازیابی باشد، حجم هر سند باید حداکثر ۲۰ مگابایت باشد.');
   if(isCloudflareD1AuthHost()){
    setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,storagePath:undefined,uploadStatus:'ready',uploadError:undefined,uploadedBy:profile.id}:item));
    setMessage('فایل در مرورگر آماده شد؛ پس از ثبت محموله مستقیماً به آرشیو تلگرام و فایل‌منیجر D1 منتقل می‌شود: '+document.name);
    return;
   }
   const previousStoragePath=document.storagePath;
   const storagePath=`${profile.organization_id}/staging/${crypto.randomUUID()}-${safeStorageFilename(document.name)}`;
   const {error}=await supabase.storage.from(BUCKET).upload(storagePath,document.file,{contentType:document.mimeType,cacheControl:'3600',upsert:false});
   if(error)throw new Error(`ذخیره امن فایل ناموفق بود: ${error.message}`);
   if(previousStoragePath && previousStoragePath!==storagePath){
    const {error:cleanupError}=await supabase.storage.from(BUCKET).remove([previousStoragePath]);
    if(cleanupError)console.warn('[ShipmentFirstPage] previous staged PDF cleanup failed:',cleanupError);
   }
   setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,storagePath,uploadStatus:'ready',uploadError:undefined,uploadedBy:profile.id}:item));
   setMessage('فایل در فضای امن سایت ذخیره شد؛ بعد از ثبت محموله، آرشیو تلگرام به‌صورت خودکار در پس‌زمینه انجام می‌شود: '+document.name);
  }catch(error:any){
   const message=error?.message||'ذخیره فایل ناموفق بود.';
   setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,uploadStatus:'failed',uploadError:message}:item));
   setMessage('فایل هنوز در مرورگر موجود است؛ ذخیره سایت کامل نشد: '+message);
  }
 };
 const renderShipmentPdfPageThumbnails=async(document:PendingShipmentDocument)=>{
  setPageSelectionLoading(true);
  setPageSelectionThumbnails([]);
  let pdf:any=null;
  try{
   pdf=await pdfjsLib.getDocument({data:new Uint8Array(await document.file.arrayBuffer())}).promise;
   const thumbnails:ShipmentPdfPageThumbnail[]=[];
   for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
    const page=await pdf.getPage(pageNumber);
    const baseViewport=page.getViewport({scale:1});
    const scale=Math.min(0.42,240/baseViewport.width,320/baseViewport.height);
    const viewport=page.getViewport({scale});
    const canvas=window.document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(viewport.width));
    canvas.height=Math.max(1,Math.ceil(viewport.height));
    const context=canvas.getContext('2d',{alpha:false});
    if(!context)throw new Error('مرورگر نتوانست تصویر صفحه PDF را آماده کند.');
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    await page.render({canvasContext:context,viewport}).promise;
    thumbnails.push({pageNumber,src:canvas.toDataURL('image/jpeg',0.58)});
    setPageSelectionThumbnails([...thumbnails]);
    canvas.width=1;canvas.height=1;page.cleanup();
   }
  }catch(error){
   setMessage(error instanceof Error?'ساخت پیش‌نمایش صفحات PDF ناموفق بود: '+error.message:'ساخت پیش‌نمایش صفحات PDF ناموفق بود.');
  }finally{
   await pdf?.destroy().catch(()=>undefined);
   setPageSelectionLoading(false);
  }
 };
 const openShipmentPdfPageSelection=(document:PendingShipmentDocument)=>{
  if(document.mimeType!=='application/pdf'||document.pageCount<2)return;
  setPageSelectionDocumentId(document.id);
  setSelectedPdfPageNumbers([]);
  setMessage('صفحات فایل اصلی نمایش داده می‌شوند؛ فقط صفحه‌های مربوط به بارنامه را انتخاب کن.');
  void renderShipmentPdfPageThumbnails(document);
 };
 const toggleShipmentPdfPage=(pageNumber:number)=>{
  setSelectedPdfPageNumbers(current=>current.includes(pageNumber)
   ?current.filter(page=>page!==pageNumber)
   :[...current,pageNumber].sort((a,b)=>a-b));
 };
 const createSelectedBillOfLadingFromPages=async()=>{
  const source=pendingDocuments.find(item=>item.id===pageSelectionDocumentId);
  if(!source){setMessage('فایل اصلی PDF برای انتخاب صفحات پیدا نشد.');return;}
  if(!selectedPdfPageNumbers.length){setMessage('حداقل یک صفحه را برای بارنامه انتخاب کن.');return;}
  setCreatingBillOfLadingPages(true);
  try{
   const chosenPages=[...selectedPdfPageNumbers];
   const derivedFile=await createBillOfLadingPagesPdf(source.file,chosenPages);
   const id=crypto.randomUUID();
   const previewUrl=URL.createObjectURL(derivedFile);
   const derived:PendingShipmentDocument={
    id,name:derivedFile.name,displayName:derivedFile.name,documentType:'OTHER',
    tags:[],operationSections:[],mimeType:'application/pdf',sizeBytes:derivedFile.size,
    pageCount:chosenPages.length,file:derivedFile,previewUrl,
    uploadStatus:'uploading',uploadedBy:profile?.id||'',
    sourceDocumentId:source.id,sourcePageNumbers:chosenPages,
   };
   const updated=assignBillOfLadingDocument([...pendingDocuments,derived],selectedBillOfLadingId,id);
   const labelled=updated.find(item=>item.id===id)!;
   setPendingDocuments(updated);
   setSelectedBillOfLadingId(id);
   setPageSelectionDocumentId('');
   setPageSelectionThumbnails([]);
   setSelectedPdfPageNumbers([]);
   setPreviewBillOfLadingId(id);
   setPreviewBillOfLadingUrl(previewUrl);
   void storePendingShipmentDocument(labelled);
   if(billOfLadingAutoLabelEnabled&&aiProviderChosen){
    setMessage('نسخهٔ بارنامه از صفحات '+chosenPages.join('، ')+' ساخته شد؛ تحلیل خودکار فقط روی همین صفحات آغاز شد.');
    extractBillOfLadingRef.current(labelled);
   }else if(billOfLadingAutoLabelEnabled){
    setMessage('نسخهٔ بارنامه از صفحات '+chosenPages.join('، ')+' ساخته شد. برای شروع تحلیل خودکار، ابتدا مدل هوش مصنوعی را انتخاب کن.');
   }else{
    setMessage('نسخهٔ جداگانهٔ بارنامه از صفحات '+chosenPages.join('، ')+' ساخته شد. فایل اصلی '+source.name+' بدون تغییر حفظ شد؛ اکنون می‌توانی بارنامه را تحلیل کنی.');
   }
  }catch(error){
   setMessage(error instanceof Error?error.message:'ساخت PDF بارنامه از صفحات انتخابی ناموفق بود.');
  }finally{setCreatingBillOfLadingPages(false);}
 };
 const uploadStagedShipmentDocuments=async(files:File[])=>{
  if(!files.length)return;
  let rejected=0;
  let hasSelectedBillOfLading=Boolean(selectedBillOfLadingId);
  for(const file of files.slice(0,1)){
   const lowerName=file.name.toLowerCase();
   const mime=(file.type||(lowerName.endsWith('.pdf')?'application/pdf':lowerName.endsWith('.png')?'image/png':(lowerName.endsWith('.jpg')||lowerName.endsWith('.jpeg'))?'image/jpeg':'')).toLowerCase();
   if(file.size<=0||file.size>FILE_ARCHIVE_MAX_BYTES||(mime!=='application/pdf'&&!['image/png','image/jpeg'].includes(mime))){rejected++;continue;}
   let pageCount=1;
   if(mime==='application/pdf'){
    let pdf:any=null;
    try{
     pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
     pageCount=pdf.numPages;
    }catch{
     rejected++;
     continue;
    }finally{await pdf?.destroy().catch(()=>undefined);}
   }
   const id=crypto.randomUUID(),previewUrl=URL.createObjectURL(file);
   const pending:PendingShipmentDocument={
    id,name:file.name,displayName:pageCount>1?'اصل سند — '+file.name:file.name,
    documentType:'OTHER',tags:[],operationSections:[],mimeType:mime,sizeBytes:file.size,
    pageCount,file,previewUrl,uploadStatus:'uploading',uploadedBy:profile?.id||'',
    ...(pageCount>1?{isOriginalSource:true}:{}),
   };
   if(mime==='application/pdf'&&pageCount>1){
    setPendingDocuments(previous=>[...previous,pending]);
    setPageSelectionDocumentId(id);
    setSelectedPdfPageNumbers([]);
    setPageSelectionThumbnails([]);
    setMessage('این PDF '+pageCount+' صفحه دارد. اصل فایل حفظ می‌شود؛ صفحات بارنامه را از پیش‌نمایش زیر انتخاب کن.');
    void storePendingShipmentDocument(pending);
    await renderShipmentPdfPageThumbnails(pending);
    continue;
   }
   const shouldSelectAsBillOfLading=!hasSelectedBillOfLading;
   const selectedDocument=shouldSelectAsBillOfLading?assignBillOfLadingDocument([pending],'',id)[0]:pending;
   setPendingDocuments(previous=>[...previous,selectedDocument]);
   if(shouldSelectAsBillOfLading){setSelectedBillOfLadingId(id);hasSelectedBillOfLading=true;}
   setPreviewBillOfLadingId(id);
   setPreviewBillOfLadingUrl(previewUrl);
   setMessage(shouldSelectAsBillOfLading?'فایل به‌عنوان بارنامه انتخاب شد؛ فایل برای آرشیو امن آماده می‌شود.':'فایل به فهرست اسناد محموله اضافه شد؛ در صورت نیاز آن را به‌عنوان بارنامه انتخاب کن.');
   void storePendingShipmentDocument(selectedDocument);
   if(shouldSelectAsBillOfLading&&billOfLadingAutoLabelEnabled&&aiProviderChosen){
    setMessage('بارنامه انتخاب شد؛ تحلیل خودکار با مدل ذخیره‌شده آغاز می‌شود.');
    extractBillOfLadingRef.current(selectedDocument);
   }
  }
  if(files.length>1)rejected+=files.length-1;
  if(rejected)setMessage(rejected+' فایل اضافه نشد. فقط PDF، JPG و PNG تا سقف ۲۰ مگابایت پشتیبانی می‌شوند؛ برای انتخاب صفحات، هر PDF را جداگانه وارد کن.');
 };
 const retryStagedShipmentDocument=(document:PendingShipmentDocument)=>{
  void storePendingShipmentDocument(document);
 };
 const previewPendingBillOfLading=async(document:PendingShipmentDocument)=>{
  if(document.mimeType==='application/pdf'){
   if(pendingDocuments.some(item=>item.uploadStatus==='uploading')){
    setMessage('ابتدا صبر کن ذخیره امن همه اسناد تمام شود؛ پس از بازگشت از PDF Studio فایل‌های دیگر محموله هم حفظ می‌شوند.');
    return;
   }
   try{
    const shipmentDraftDocuments=pendingDocuments.map(item=>({
     id:item.id,name:item.name,displayName:item.displayName,documentType:item.documentType,
     tags:item.tags,operationSections:item.operationSections,mimeType:item.mimeType,
     sizeBytes:item.sizeBytes,pageCount:item.pageCount,storagePath:item.storagePath,
     uploadedBy:item.uploadedBy,extractedFields:item.extractedFields,
     billOfLadingAutoAssigned:item.billOfLadingAutoAssigned,
     billOfLadingPreviousDocumentType:item.billOfLadingPreviousDocumentType,
     billOfLadingPreviousDisplayName:item.billOfLadingPreviousDisplayName,
     isOriginalSource:item.isOriginalSource,sourceDocumentId:item.sourceDocumentId,sourcePageNumbers:item.sourcePageNumbers,
    }));
    formDraft.saveDraftNow();
    const transferId=await createAppFileTransfer(pendingDocuments.map(item=>item.file),'pdf-studio',{
     returnTo:'shipment',primaryDocumentId:document.id,selectedBillOfLadingId,
     shipmentDraftDocuments,
    });
    navigate('/pdf-studio?fileTransfer='+encodeURIComponent(transferId));
   }catch(error){
    setMessage(error instanceof Error?error.message:'انتقال فایل به PDF Studio ناموفق بود.');
   }
   return;
  }
  if(previewBillOfLadingId===document.id){setPreviewBillOfLadingId('');setPreviewBillOfLadingUrl('');return;}
  setPreviewBillOfLadingId(document.id);
  setPreviewBillOfLadingUrl(document.previewUrl);
 };

 useEffect(()=>{
  const transferId=incomingShipmentFileTransferId;
  if(!transferId||handledShipmentFileTransfers.current.has(transferId)||!profile?.id)return;
  handledShipmentFileTransfers.current.add(transferId);
  void consumeAppFileTransferWithContext(transferId,'shipment').then(async({files,context})=>{
   const metadata=Array.isArray(context?.shipmentDraftDocuments)?context.shipmentDraftDocuments as Array<Record<string,unknown>>:[];
   if(!metadata.length||metadata.length!==files.length)throw new Error('اطلاعات اسناد موقت محموله با فایل‌های برگشتی تطابق ندارد؛ هیچ فایلی جایگزین نشد.');
   const editedDocumentId=String(context?.editedDocumentId||'');
   if(!metadata.some(item=>String(item.id||'')===editedDocumentId))throw new Error('سند ویرایش‌شده در فهرست اسناد محموله پیدا نشد.');
   const selectedId=String(context?.selectedBillOfLadingId||'');
   const restored:PendingShipmentDocument[]=[];
   for(let index=0;index<metadata.length;index++){
    const item=metadata[index];
    const id=String(item.id||'');
    const isEdited=id===editedDocumentId;
    const originalName=String(item.name||files[index].name||'document.pdf');
    const mimeType=isEdited?'application/pdf':String(item.mimeType||files[index].type||'application/octet-stream');
    const restoredFile=new File([files[index]],originalName,{type:mimeType,lastModified:files[index].lastModified||Date.now()});
    let pageCount=Math.max(1,Number(item.pageCount)||1);
    if(isEdited){
     const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await restoredFile.arrayBuffer())}).promise;
     pageCount=pdf.numPages;await pdf.destroy();
    }
    const previewUrl=URL.createObjectURL(restoredFile);
    restored.push({
     id,name:originalName,displayName:String(item.displayName||originalName),
     documentType:String(item.documentType||'OTHER'),tags:Array.isArray(item.tags)?item.tags.filter((tag):tag is string=>typeof tag==='string'):[],
     operationSections:Array.isArray(item.operationSections)?item.operationSections.filter((section):section is string=>typeof section==='string'):[],
     mimeType,sizeBytes:restoredFile.size,pageCount,file:restoredFile,previewUrl,
     storagePath:typeof item.storagePath==='string'&&item.storagePath?item.storagePath:undefined,
     uploadStatus:isEdited||!item.storagePath?'uploading':'ready',
     uploadedBy:String(item.uploadedBy||profile.id),
     extractedFields:item.extractedFields&&typeof item.extractedFields==='object'?item.extractedFields as Record<string,string>:undefined,
     billOfLadingAutoAssigned:item.billOfLadingAutoAssigned===true,
     billOfLadingPreviousDocumentType:typeof item.billOfLadingPreviousDocumentType==='string'?item.billOfLadingPreviousDocumentType:undefined,
     billOfLadingPreviousDisplayName:typeof item.billOfLadingPreviousDisplayName==='string'?item.billOfLadingPreviousDisplayName:undefined,
     isOriginalSource:item.isOriginalSource===true,
     sourceDocumentId:typeof item.sourceDocumentId==='string'?item.sourceDocumentId:undefined,
     sourcePageNumbers:Array.isArray(item.sourcePageNumbers)?item.sourcePageNumbers.filter((page):page is number=>typeof page==='number'&&Number.isInteger(page)):undefined,
    });
   }
   setPendingDocuments(restored);
   setSelectedBillOfLadingId(restored.some(item=>item.id===selectedId)?selectedId:'');
   const edited=restored.find(item=>item.id===editedDocumentId)!;
   setPreviewBillOfLadingId(edited.id);setPreviewBillOfLadingUrl(edited.previewUrl);
   setMessage('نسخه ویرایش‌شده PDF برگشت؛ '+restored.length+' سند ثبت محموله حفظ شده است. در حال ذخیره نسخه جدید و جایگزینی فایل موقت قبلی…');
   restored.filter(item=>item.id===editedDocumentId||!item.storagePath).forEach(item=>void storePendingShipmentDocument(item));
  }).catch(error=>{
   setMessage(error instanceof Error?error.message:'دریافت نسخه ویرایش‌شده از PDF Studio ناموفق بود.');
  }).finally(()=>{
   setSearchParams(current=>{const next=new URLSearchParams(current);next.delete('shipmentFileTransfer');return next;},{replace:true});
  });
 },[incomingShipmentFileTransferId,profile?.id,setSearchParams,storePendingShipmentDocument]);
 const extractSelectedBillOfLading=async(targetDocument?:PendingShipmentDocument,providerOverride?:'cloudflare'|'groq'|'openai'|'gemini')=>{
   const selectedDocument=targetDocument||pendingDocuments.find(item=>item.id===selectedBillOfLadingId);
   if(!selectedDocument){setMessage('ابتدا فایل بارنامه یا سند حمل را انتخاب کن.');return;}
   setExtractingBillOfLadingId(selectedDocument.id);
   setMessage('در حال آماده‌سازی بارنامه و ارسال فقط به ارائه‌دهندهٔ انتخاب‌شده ('+({cloudflare:'Cloudflare AI',groq:'Groq',openai:'OpenAI',gemini:'Gemini'}[providerOverride||aiProvider])+')؛ لطفاً تا پایان استخراج صبر کن.');
   try{
    const fields=[
     {key:'ownerName',label:'نام صاحب کالا (فقط در صورت تصریح صریح مالک/صاحب کالا در سند)',options:clients.map(client=>String(client.name||'').trim()).filter(Boolean).slice(0,100)},
     {key:'shippingLine',label:'شرکت کشتیرانی'},
     {key:'billOfLading',label:'شماره بارنامه'},
     {key:'billOfLadingYear',label:'سال بارنامه'},
     {key:'voyageNo',label:'شماره سفر یا Voyage'},
     {key:'vesselName',label:'نام کشتی'},
     {key:'imo',label:'شماره IMO کشتی'},
     {key:'flag',label:'کد دوحرفی پرچم کشتی'},
     {key:'originPort',label:'بندر مبدأ'},
     {key:'destinationPort',label:'بندر مقصد'},
     {key:'count',label:'تعداد یا مقدار محموله'},
     {key:'unit',label:'واحد تعداد یا مقدار'},
     {key:'net',label:'وزن خالص'},
     {key:'gross',label:'وزن ناخالص'},
     {key:'currentStatus',label:'وضعیت فعلی کشتی یا محموله',options:statuses.map(item=>String(item[0]))},
     {key:'currentLocation',label:'موقعیت فعلی کشتی'},
     {key:'transportDocumentsStatus',label:'آمادگی اسناد حمل',options:['ready','not_ready']},
     {key:'releaseInvoicePaymentStatus',label:'وضعیت پرداخت صورتحساب ترخیصیه',options:['paid','unpaid']},
    ];
    const requestAi=async(payload:Record<string,unknown>)=>{
     const response=await fetch('/api/ai',{
      method:'POST',
      credentials:'same-origin',
      headers:{'Content-Type':'application/json','Accept':'application/json'},
      cache:'no-store',
      body:JSON.stringify({
       provider:providerOverride||aiProvider,
       extraction:true,
       shipmentExtraction:true,
       query:'از سند بارگذاری‌شده مشخصات واقعی لازم برای ثبت شروع عملیات را استخراج کن. هیچ مقدار را حدس نزن.',
       formSchema:fields,
       page_context:'مرحله ۱ ثبت محموله Customs OS. استخراج صاحب کالا، مشخصات محموله، کشتی، سفر، وضعیت کشتی و اطلاعات سند. فایل فقط در حافظه همین درخواست پردازش می‌شود؛ هیچ ذخیره خودکاری انجام نده.'+(selectedDocument.sourcePageNumbers?.length?' صفحات انتخاب‌شده از فایل اصلی: '+selectedDocument.sourcePageNumbers.join('، '):''),
       ...payload,
      }),
     });
     const result=await response.json().catch(()=>({error:'INVALID_RESPONSE'})) as {error?:string;message?:string;answer?:string;data?:Record<string,string>|null;status?:string;provider?:string;model?:string};
     if(!response.ok){
      const messages:Record<string,string>={
       UNAUTHORIZED:'نشست ورود معتبر نیست؛ دوباره وارد شو.',
       AI_AUTH_NOT_CONFIGURED:'اتصال احراز هویت D1 در Worker آماده نیست.',
       AI_NOT_CONFIGURED:'اتصال یا کلید '+({cloudflare:'Cloudflare AI',groq:'Groq',openai:'OpenAI',gemini:'Gemini'}[providerOverride||aiProvider])+' در تنظیمات Worker آماده نیست؛ نام Secret یا Binding را بررسی کن.',
       AI_RATE_LIMITED:'سهمیه یا محدودیت درخواست ارائه‌دهندهٔ انتخاب‌شده تمام شده است. هیچ ارائه‌دهندهٔ دیگری خودکار استفاده نمی‌شود؛ سهمیه را بررسی کن یا خودت ارائه‌دهنده را تغییر بده.',
       AI_TIMEOUT:'پردازش سند بیش از زمان مجاز طول کشید؛ دوباره تلاش کن.',
       AI_INVALID_JSON:'خروجی مدل ساختار قابل‌خواندن نداشت.',
       AI_INVALID_DOCUMENT_IMAGES:'تصاویر صفحات PDF معتبر نبودند.',
       AI_DOCUMENT_REQUIRED:'تصویری از صفحه برای تحلیل به هوش مصنوعی نرسید؛ صفحات را دوباره انتخاب کن.',
       AI_DOCUMENT_UNSUPPORTED:'ارائه‌دهندهٔ انتخاب‌شده این نوع فایل را مستقیم پشتیبانی نمی‌کند؛ صفحات PDF باید به تصویر تبدیل شوند.',
       AI_EMPTY_RESPONSE:'ارائه‌دهندهٔ هوش مصنوعی پاسخ خالی برگرداند؛ دوباره تلاش کن یا مدل دیگری را خودت انتخاب کن.',
       AI_PROVIDER_ERROR:'ارائه‌دهندهٔ انتخاب‌شده درخواست را نپذیرفت. مدل و دسترسی کلید API را بررسی کن؛ ارائه‌دهندهٔ دیگری خودکار استفاده نمی‌شود.',
       DOCUMENT_TOO_LARGE:'حجم داده ارسالی برای پردازش بیش از حد مجاز است.',
       TOO_MANY_DOCUMENT_PAGES:'تعداد صفحات ارسالی از حد مجاز هر درخواست بیشتر است.',
       UNSUPPORTED_DOCUMENT_TYPE:'نوع فایل برای استخراج پشتیبانی نمی‌شود.',
       AI_PROVIDER_INVALID:'مدل هوش مصنوعی انتخاب‌شده معتبر نیست.',
      };
      throw new Error(messages[result.error||'']||result.message||'پردازش سند در Cloudflare Worker ناموفق بود. ('+(result.error||response.status)+')');
     }
     if(result.status!=='completed'||!result.data||typeof result.data!=='object')throw new Error(result.answer||'مدل هیچ فیلد قابل‌استفاده‌ای برنگرداند.');
     return result;
    };
    const merged:Record<string,string>={};
    const conflicts=new Set<string>();
    const summaries:string[]=[];
    const mergeResult=(result:{answer?:string;data?:Record<string,string>|null},pageLabel:string)=>{
     if(result.answer?.trim())summaries.push(pageLabel+': '+result.answer.trim());
     for(const [key,rawValue] of Object.entries(result.data||{})){
      const value=String(rawValue||'').trim();
      if(!value||value==='-'||value==='—'||/^x{2,}$/i.test(value)||conflicts.has(key))continue;
      if(merged[key]&&merged[key].localeCompare(value,'fa',{sensitivity:'base'})!==0){
       conflicts.add(key);
       delete merged[key];
      }else merged[key]=value;
     }
    };
    if(selectedDocument.mimeType==='application/pdf'){
     const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await selectedDocument.file.arrayBuffer())}).promise;
     try{
      if(pdf.numPages>48)throw new Error('این سند '+pdf.numPages+' صفحه دارد. برای حفظ دقت، در این مرحله حداکثر ۴۸ صفحه در هر نوبت تحلیل می‌شود؛ صفحات ضروری را در PDF Studio جدا کن.');
      const pageBatch:Array<{data:string;mime_type:string;page_number:number}>=[];
      const maxPagesPerRequest=(providerOverride||aiProvider)==='groq'?3:6;
      for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
       const page=await pdf.getPage(pageNumber);
       const baseViewport=page.getViewport({scale:1});
       const scale=Math.min(1.25,1700/baseViewport.width,2200/baseViewport.height);
       const viewport=page.getViewport({scale});
       const canvas=window.document.createElement('canvas');
       canvas.width=Math.max(1,Math.ceil(viewport.width));
       canvas.height=Math.max(1,Math.ceil(viewport.height));
       const context=canvas.getContext('2d');
       if(!context)throw new Error('مرورگر نتوانست تصویر صفحه PDF را آماده کند.');
       await page.render({canvasContext:context,viewport}).promise;
       let encoded=canvas.toDataURL('image/jpeg',0.68).split(',')[1]||'';
       if(encoded.length>2_200_000)encoded=canvas.toDataURL('image/jpeg',0.48).split(',')[1]||'';
       if(!encoded)throw new Error('تبدیل صفحه '+pageNumber+' به تصویر ناموفق بود.');
       const sourcePageNumber=selectedDocument.sourcePageNumbers?.[pageNumber-1]||pageNumber;
       pageBatch.push({data:encoded,mime_type:'image/jpeg',page_number:sourcePageNumber});
       canvas.width=0;canvas.height=0;page.cleanup();
       if(pageBatch.length===maxPagesPerRequest||pageNumber===pdf.numPages){
        const sourcePagesInBatch=pageBatch.map(item=>item.page_number);
        setMessage('در حال استخراج با '+({cloudflare:'Cloudflare AI',groq:'Groq',openai:'OpenAI',gemini:'Gemini'}[providerOverride||aiProvider])+' · صفحات '+sourcePagesInBatch.join('، ')+' از فایل اصلی؛ فایل فقط به همین ارائه‌دهندهٔ انتخاب‌شده ارسال می‌شود.');
        const response=await requestAi({document_images:pageBatch,page_context:'مرحله ۱ ثبت محموله. صفحات '+sourcePagesInBatch.join('، ')+' از فایل اصلی PDF. فقط اطلاعاتی را ثبت کن که در همین صفحات دیده می‌شود.'});
        mergeResult(response,'صفحات '+sourcePagesInBatch.join('، '));
        pageBatch.length=0;
       }
      }
     }finally{await pdf.destroy();}
    }else{
     if(!['image/jpeg','image/png','image/webp'].includes(selectedDocument.mimeType))throw new Error('فقط PDF، JPEG، PNG و WebP برای استخراج پشتیبانی می‌شوند.');
     if(selectedDocument.sizeBytes>12*1024*1024)throw new Error('برای پردازش مستقیم تصویر، حجم فایل باید حداکثر ۱۲ مگابایت باشد. تصویر را کوچک‌تر کن یا از سند PDF استفاده کن.');
     const encoded=await fileToBase64(selectedDocument.file);
     const response=await requestAi({document_data:encoded,document_mime_type:selectedDocument.mimeType,document_file_name:selectedDocument.name});
     mergeResult(response,'سند انتخاب‌شده');
    }
    const val=(key:string)=>String(merged[key]||'').trim();
    const ownerName=val('ownerName');
    const owner=ownerName?clients.find(client=>same(String(client.name||''),ownerName)):null;
    const extractedTransportStatus=val('transportDocumentsStatus');
    const extractedReleasePaymentStatus=val('releaseInvoicePaymentStatus');
    setForm(previous=>({
     ...previous,
     shippingLine:val('shippingLine')||previous.shippingLine,
     billOfLading:val('billOfLading')||previous.billOfLading,
     year:val('billOfLadingYear')||previous.year,
     voyage:val('voyageNo')||previous.voyage,
     vessel:val('vesselName')||previous.vessel,
     imo:val('imo')||previous.imo,
     flag:val('flag')||previous.flag,
     originPort:val('originPort')||previous.originPort,
     destinationPort:val('destinationPort')||previous.destinationPort,
     count:val('count')||previous.count,
     unit:val('unit')||previous.unit,
     net:val('net')||previous.net,
     gross:val('gross')||previous.gross,
     status:statuses.some(item=>String(item[0])===val('currentStatus'))?val('currentStatus'):previous.status,
     location:val('currentLocation')||previous.location,
     transportDocumentsStatus:extractedTransportStatus==='ready'||extractedTransportStatus==='not_ready'?extractedTransportStatus as 'ready'|'not_ready':previous.transportDocumentsStatus,
     releaseInvoicePaymentStatus:extractedReleasePaymentStatus==='paid'||extractedReleasePaymentStatus==='unpaid'?extractedReleasePaymentStatus as 'paid'|'unpaid':previous.releaseInvoicePaymentStatus,
    }));
    setPendingDocuments(previous=>previous.map(item=>item.id===selectedDocument.id?{...item,extractedFields:merged}:item));
    const missingOwner=!!ownerName&&!owner;
    const ownerConflict=!!owner&&owner.id!==form.ownerId;
    const conflictLabel=conflicts.size?' چند فیلد بین صفحات سند اختلاف داشتند و برای جلوگیری از انتخاب حدسی خالی گذاشته شدند: '+Array.from(conflicts).join('، ')+'.':'';
    const summaryText=summaries.join(' · ').slice(0,500);
    setMessage('استخراج با '+({cloudflare:'Cloudflare AI',groq:'Groq',openai:'OpenAI',gemini:'Gemini'}[providerOverride||aiProvider])+' انجام شد؛ '+Object.keys(merged).length+' فیلد به‌صورت پیش‌نویس در فرم قرار گرفت. '+(ownerConflict?'نام صاحب کالا با صاحب کالای انتخاب‌شده تفاوت دارد؛ بررسی دستی لازم است. ':missingOwner?'نام صاحب کالا در فهرست مشتریان دقیقاً پیدا نشد؛ لطفاً دستی انتخاب و بررسی کن. ':'')+conflictLabel+(summaryText?'خلاصه AI: '+summaryText+' ':'')+'هیچ محموله‌ای خودکار ذخیره نشد؛ پس از تطبیق با اصل سند، دکمه ذخیره را بزن.');
   }catch(error){
    setMessage(error instanceof Error?error.message:'استخراج سند ناموفق بود. فایل انتخاب‌شده و نسخه در حال آرشیو دست‌نخورده باقی مانده‌اند؛ دوباره تلاش کن.');
   }finally{setExtractingBillOfLadingId('');}
  };

const openShipmentFieldSource=async(fieldKey:string,fieldLabel:string,rawValue:string)=>{
 const value=String(rawValue||'').trim();
 if(!value){setMessage('برای این فیلد هنوز مقداری ثبت نشده است.');return;}
 const pendingSources=pendingDocuments.filter(item=>item.mimeType==='application/pdf'||item.file.type==='application/pdf'||/\.pdf$/i.test(item.name))
  .sort((a,b)=>(String(b.extractedFields?.[fieldKey]||'').trim()===value?1:0)-(String(a.extractedFields?.[fieldKey]||'').trim()===value?1:0)||(a.id===selectedBillOfLadingId?-1:0)-(b.id===selectedBillOfLadingId?-1:0));
 const storedSources=docs.filter(item=>item.file_asset_id&&(item.mime_type==='application/pdf'||/\.pdf$/i.test(item.original_file_name||item.document_name)))
  .sort((a,b)=>(/بارنامه|bill.?of.?lading|\bbl\b/i.test(b.document_name+' '+b.original_file_name)?1:0)-(/بارنامه|bill.?of.?lading|\bbl\b/i.test(a.document_name+' '+a.original_file_name)?1:0));
 if(!pendingSources.length&&!storedSources.length){setMessage('برای نمایش منبع، فایل PDF بارنامه یا سند مرتبط در این محموله پیدا نشد.');return;}
 setShipmentFieldSourceLoading(true);setMessage('در حال پیدا کردن منبع دقیق «'+fieldLabel+'» در PDF…');
 let previewPdf:any=null;
 try{
  const candidates:Array<{name:string;file?:File;assetId?:string}>=[
   ...pendingSources.map(item=>({name:item.displayName||item.name,file:item.file})),
   ...storedSources.map(item=>({name:item.document_name||item.original_file_name,assetId:item.file_asset_id||undefined})),
  ];
  let matched:{name:string;pageNumber:number;box:{x:number;y:number;width:number;height:number};quote:string;pdf:any}|null=null;
  for(const candidate of candidates.slice(0,8)){
   let bytes:ArrayBuffer;
   if(candidate.file)bytes=await candidate.file.arrayBuffer();
   else{
    const response=await fetch('/api/files/'+encodeURIComponent(candidate.assetId||'')+'/download',{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)continue;
    bytes=await response.arrayBuffer();
   }
   const currentPdf=await pdfjsLib.getDocument({data:new Uint8Array(bytes)}).promise;
   let currentMatch:null|{pageNumber:number;box:{x:number;y:number;width:number;height:number};quote:string}=null;
   try{
    for(let pageNumber=1;pageNumber<=Math.min(currentPdf.numPages,48);pageNumber++){
     const page=await currentPdf.getPage(pageNumber);
     const viewport=page.getViewport({scale:1});
     const content=await page.getTextContent();
     const index=buildPdfPageEvidenceIndex(pageNumber,content.items as PdfEvidenceTextItem[],viewport.transform);
     const found=findPdfFieldEvidence(fieldKey,value,[index]);
     page.cleanup();
     if(found){currentMatch={pageNumber:found.pageNumber,box:found.boundingBox,quote:found.quotedText};break;}
    }
   }catch(error){await currentPdf.destroy();throw error;}
   if(currentMatch){matched={name:candidate.name,pageNumber:currentMatch.pageNumber,box:currentMatch.box,quote:currentMatch.quote,pdf:currentPdf};break;}
   await currentPdf.destroy();
  }
  if(!matched){setMessage('مقدار این فیلد در لایه متنی PDF پیدا نشد. ممکن است سند اسکن‌شده یا مقدار استخراج‌شده متفاوت باشد؛ محل حدسی نمایش داده نشد.');return;}
  previewPdf=matched.pdf;
  const page=await previewPdf.getPage(matched.pageNumber);
  const viewport=page.getViewport({scale:1.75});
  const canvas=window.document.createElement('canvas');
  canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
  const context=canvas.getContext('2d',{alpha:false});
  if(!context)throw new Error('آماده‌سازی پیش‌نمایش سند ناموفق بود.');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:context,viewport}).promise;
  const box=matched.box,scale=viewport.scale,left=box.x*scale,top=box.y*scale,width=box.width*scale,height=box.height*scale,padding=60;
  const cropLeft=Math.max(0,Math.floor(left-padding)),cropTop=Math.max(0,Math.floor(top-padding));
  const cropRight=Math.min(canvas.width,Math.ceil(left+width+padding)),cropBottom=Math.min(canvas.height,Math.ceil(top+height+padding));
  const cropWidth=Math.max(1,cropRight-cropLeft),cropHeight=Math.max(1,cropBottom-cropTop);
  const crop=window.document.createElement('canvas');crop.width=cropWidth;crop.height=cropHeight;
  const cropContext=crop.getContext('2d');
  if(!cropContext)throw new Error('برش منبع سند آماده نشد.');
  cropContext.drawImage(canvas,cropLeft,cropTop,cropWidth,cropHeight,0,0,cropWidth,cropHeight);
  cropContext.strokeStyle='#e11d48';cropContext.lineWidth=4;
  cropContext.strokeRect(left-cropLeft,top-cropTop,width,height);
  setShipmentFieldSourcePreview({image:crop.toDataURL('image/png'),quote:matched.quote,documentName:matched.name,pageNumber:matched.pageNumber,fieldLabel});
  setMessage('');canvas.width=1;canvas.height=1;crop.width=1;crop.height=1;page.cleanup();
 }catch(error){setMessage(error instanceof Error?error.message:'نمایش منبع فیلد ناموفق بود.');}
 finally{await previewPdf?.destroy().catch(()=>undefined);setShipmentFieldSourceLoading(false);}
};
const renderShipmentFieldSourceButton=(fieldKey:string,fieldLabel:string,value:string)=>{
 const hasValue=!!String(value||'').trim();
 return <button type="button" aria-label={'پیش‌نمایش منبع '+fieldLabel} title={hasValue?'مشاهده قسمت این فیلد در سند':'برای این فیلد مقدار ثبت نشده است'} disabled={!hasValue||shipmentFieldSourceLoading} onClick={()=>void openShipmentFieldSource(fieldKey,fieldLabel,value)} className={'mr-2 inline-flex h-7 w-7 items-center justify-center rounded-lg border app-border '+(hasValue?'text-blue-600 hover:bg-blue-500/10':'app-muted opacity-40')}><Eye size={15}/></button>;
};
 extractBillOfLadingRef.current=(document,provider)=>{void extractSelectedBillOfLading(document,provider)};
 const save=async()=>{
  if(!profile?.organization_id)return setMessage('سازمان کاربر مشخص نیست.');
  if(!form.ownerId)return setMessage('صاحب کالا را انتخاب کنید.');
  if(!clients.some(c=>c.id===form.ownerId))return setMessage('صاحب کالا برای این سازمان معتبر نیست.');
  const unresolvedMultiPagePdf=pendingDocuments.find(document=>document.isOriginalSource&&document.pageCount>1&&document.documentType==='BILL_OF_LADING');
  if(unresolvedMultiPagePdf)return setMessage('برای فایل چندصفحه‌ای «'+unresolvedMultiPagePdf.name+'» ابتدا صفحات بارنامه را انتخاب و نسخهٔ بارنامه را بساز. فایل اصلی حذف یا تغییر نمی‌کند.');
    if(pendingDocuments.some(document=>document.uploadStatus!=='ready'||(!isCloudflareD1AuthHost()&&!document.storagePath)))return setMessage('ذخیره امن بعضی فایل‌ها هنوز تکمیل نشده است؛ تا نمایش وضعیت آماده صبر کن یا تلاش دوباره را بزن.');
  if(!form.vessel.trim())return setMessage('نام کشتی را وارد یا انتخاب کنید.');
  if(!form.count.trim()||!form.net.trim()||!form.gross.trim())return setMessage('تعداد، وزن خالص و وزن ناخالص را تکمیل کنید.');
   const existingDuplicate=rows.find(row=>sameShipmentUniqueKey(row,form,selected));
   if(existingDuplicate){setDuplicateShipment(existingDuplicate);setMessage('این ترکیب شماره بارنامه، کشتیرانی و سال قبلاً ثبت شده است. برای جلوگیری از ساخت پرونده تکراری، محموله موجود را باز کنید.');return;}
   setDuplicateShipment(null);
  setBusy(true);setMessage('در حال ذخیره شروع عملیات...');
  try{
   if(isCloudflareD1AuthHost()){
    const chosenOrder=registrationOrders.find(order=>order.id===form.registrationOrderId);
    if(form.registrationOrderId&&!chosenOrder)throw new Error('ثبت سفارش انتخاب‌شده در فهرست سازمان پیدا نشد؛ صفحه را بروزرسانی کنید.');
    if(chosenOrder?.is_closed)throw new Error('ثبت سفارش انتخاب‌شده نهایی شده و امکان افزودن محموله جدید ندارد.');
    if(chosenOrder&&chosenOrder.client_id!==form.ownerId)throw new Error('صاحب کالای محموله باید با صاحب کالای ثبت سفارش یکسان باشد.');
    const payload={
     clientId:form.ownerId,registrationOrderId:form.registrationOrderId||null,
     shippingLine:form.shippingLine||null,billOfLading:form.billOfLading.trim()||null,
     billOfLadingYear:form.billOfLading.trim()?num(form.year):null,voyageNo:form.voyage||null,
     vesselName:form.vessel.trim(),vesselImo:digits(form.imo).replace(/\D/g,'')||null,
     vesselFlag:form.flag.toUpperCase()||null,originPort:form.originPort||null,destinationPort:form.destinationPort||null,
     cargoCount:num(form.count),cargoCountUnit:form.unit||'رول',netWeightKg:num(form.net),grossWeightKg:num(form.gross),
     currentStatus:form.status||'draft',currentLocation:form.location||null,
     transportDocumentsStatus:form.transportDocumentsStatus,releaseInvoicePaymentStatus:form.releaseInvoicePaymentStatus,
     registrationOrderNo:chosenOrder?.order_number||null,
    };
    const response=await fetch(selected?'/api/shipments/'+encodeURIComponent(selected):'/api/shipments',{
     method:selected?'PATCH':'POST',credentials:'same-origin',cache:'no-store',
     headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
    });
    const result=await response.json() as {ok?:boolean;error?:string;shipment?:Row};
    if(!response.ok||!result.ok||!result.shipment?.id)throw new Error(result.error||'ذخیره محموله در D1 تأیید نشد.');
    const shipmentId=result.shipment.id;
    setSelected(shipmentId);
    let linked=0;const failed:string[]=[];const completedIds:string[]=[];
    if(pendingDocuments.length){
     const folderResult=await listCloudflareFileManagerFolders();
     const shipmentFolder=folderResult.folders.find(folder=>folder.shipment_id===shipmentId&&folder.folder_type==='shipment');
     const uploadFolder=shipmentFolder?folderResult.folders.find(folder=>folder.parent_id===shipmentFolder.id&&folder.folder_type==='other'):null;
     if(!uploadFolder)failed.push('پوشه «سایر اسناد» محموله در فایل‌منیجر ساخته نشد.');
     else for(const staged of pendingDocuments){
      try{
       const documentName=staged.displayName.trim()||staged.name;
       const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(staged.file,{
        folderId:uploadFolder.id,shipmentId,documentType:staged.documentType,documentName,
        tags:staged.tags,operationSections:staged.operationSections,
       });
       await uploadCloudflareFileManagerFile(staged.file,{
        folderId:uploadFolder.id,shipmentId,documentType:staged.documentType,documentName,
        tags:staged.tags,operationSections:staged.operationSections,idempotencyKey,
       });
       linked++;completedIds.push(staged.id);
      }catch(uploadError:any){failed.push(staged.name+': '+(uploadError?.message||'آرشیو فایل ناموفق بود.'));}
     }
    }
    if(completedIds.length){
     const completedSet=new Set(completedIds);
     setPendingDocuments(previous=>previous.filter(item=>!completedSet.has(item.id)));
     pendingDocuments.filter(item=>completedSet.has(item.id)).forEach(item=>URL.revokeObjectURL(item.previewUrl));
     if(completedSet.has(selectedBillOfLadingId)){
      setSelectedBillOfLadingId('');setPreviewBillOfLadingId('');setPreviewBillOfLadingUrl('');
     }
    }
    setMessage('محموله در D1 ذخیره شد؛ '+linked+' سند به فایل‌منیجر و آرشیو تلگرام متصل شد.'+(failed.length?' موارد نیازمند تلاش مجدد: '+failed.join(' · '):''));
    await load();await loadDocs(shipmentId);
    return;
   }
   await ensureFreshSession();
   const vessel=await ensureVessel();const owner=clients.find(c=>c.id===form.ownerId);
   const display=buildShipmentDisplayName({cargo_count:num(form.count),cargo_count_unit:form.unit||'رول',client_name:owner?.name,vessel_name:vessel.name});
   const chosenRegistrationOrder=registrationOrders.find(order=>order.id===form.registrationOrderId);if(form.registrationOrderId&&!chosenRegistrationOrder)return setMessage('ثبت سفارش انتخاب‌شده در فهرست سازمان پیدا نشد؛ صفحه را بروزرسانی کنید.');if(chosenRegistrationOrder?.is_closed)return setMessage('ثبت سفارش انتخاب‌شده نهایی شده و امکان افزودن محموله جدید ندارد.');if(chosenRegistrationOrder&&chosenRegistrationOrder.client_id!==form.ownerId)return setMessage('صاحب کالای محموله باید با صاحب کالای ثبت سفارش یکسان باشد؛ ثبت سفارش بدون صاحب کالا قابل اتصال نیست.');
   const payload={organization_id:profile.organization_id,registration_order_id:form.registrationOrderId||null,client_id:form.ownerId,vessel_id:vessel.id,transport_mode:'sea',shipping_line:form.shippingLine||null,bill_of_lading_no:form.billOfLading.trim()||null,bill_of_lading_year:form.billOfLading.trim()?num(form.year):null,voyage_no:form.voyage||null,origin_port:form.originPort||null,destination_port:form.destinationPort||null,cargo_count:num(form.count),cargo_count_unit:form.unit||'رول',net_weight_kg:num(form.net),gross_weight_kg:num(form.gross),current_status:form.status||'draft',current_location:form.location||null,transport_documents_status:form.transportDocumentsStatus,release_invoice_payment_status:form.releaseInvoicePaymentStatus,display_name:display};
   let shipmentId=selected;
   if(selected){const{error}=await supabase.from('shipments').update(payload).eq('id',selected).eq('organization_id',profile.organization_id);if(error)throw error}
   else{
    const{data,error}=await supabase.from('shipments').insert(payload).select('id').single();if(error)throw error;shipmentId=data.id;
    const{data:caseId,error:ce}=await supabase.rpc('create_case_workflow',{p_client_name:owner?.name||'',p_registration_order_no:null});if(ce)throw ce;
    const{error:le}=await supabase.rpc('link_shipment_to_case',{p_shipment_id:shipmentId,p_case_id:caseId});if(le)throw le;
    const{error:ca}=await supabase.from('cases').update({display_name:display}).eq('id',caseId);if(ca)throw ca;
   }
   const{error:te}=await supabase.rpc('set_shipment_tracking_status',{p_shipment_id:shipmentId,p_status:form.status||'draft',p_location:form.location||null,p_event_time:new Date().toISOString(),p_time_type:'actual',p_notes:'شروع عملیات / مدیریت محموله',p_source:'Customs OS'});if(te)throw te;
   const linkedDocumentIds:string[]=[];let documentLinkWarnings=0;
    const shipmentFolder=await getDefaultShipmentUploadFolder(shipmentId);
    for(const staged of pendingDocuments){
     try{
      const {data:doc,error:docError}=await supabase.from('shipment_documents').insert({
       organization_id:profile.organization_id,shipment_id:shipmentId,uploaded_by:staged.uploadedBy,
       document_name:staged.displayName.trim()||staged.name,original_file_name:staged.name,document_type:staged.documentType,tags:staged.tags,operation_sections:staged.operationSections,
        storage_path:staged.storagePath!,storage_backend:'supabase',
        folder_id:shipmentFolder.id,telegram_archive_requested:true,
       mime_type:staged.mimeType,file_size_bytes:staged.sizeBytes,
       extraction_status:staged.extractedFields?'completed':'pending'
      }).select('id').single();
      if(docError||!doc)throw docError||new Error('اتصال سند آرشیوشده به محموله ناموفق بود.');
      if(staged.extractedFields){
       const rows=Object.entries(staged.extractedFields).filter(([,v])=>String(v||'').trim()).map(([key,value])=>({
        organization_id:profile.organization_id,shipment_id:shipmentId,document_id:doc.id,
        field_key:key,field_label:key,extracted_value:value,extraction_method:'ai-assistant',confidence:null
       }));
       if(rows.length){const {error:extractionError}=await supabase.from('shipment_document_extractions').upsert(rows,{onConflict:'shipment_id,document_id,field_key'});if(extractionError)throw extractionError;}
      }
      linkedDocumentIds.push(staged.id);
     }catch(documentError){documentLinkWarnings++;console.error('[ShipmentFirstPage] archived document link failed:',documentError);}
    }
    if(linkedDocumentIds.length){
     const linked=pendingDocuments.filter(item=>linkedDocumentIds.includes(item.id));
     setPendingDocuments(previous=>previous.filter(item=>!linkedDocumentIds.includes(item.id)));
     linked.forEach(item=>URL.revokeObjectURL(item.previewUrl));
     if(linked.some(item=>item.id===selectedBillOfLadingId)){setSelectedBillOfLadingId('');setPreviewBillOfLadingId('');setPreviewBillOfLadingUrl('');}
    }
    setSelected(shipmentId);
    setMessage(`محموله ذخیره شد؛ ${linkedDocumentIds.length} سند به محموله متصل و برای آرشیو خودکار تلگرام در صف پس‌زمینه قرار گرفت.${documentLinkWarnings?' اتصال '+documentLinkWarnings+' سند نیازمند بررسی است.':''}`);
    await load();
}catch(e:any){
   if(e?.code==='23505'&&String(e?.message||'').includes('uq_shipments_bl_line_year')){
    let duplicate=rows.find(row=>sameShipmentUniqueKey(row,form,selected))||null;
    const year=num(form.year);
    if(!duplicate&&profile?.organization_id&&form.billOfLading.trim()&&form.shippingLine.trim()&&year!==null){
     try{
      const {data:conflicts,error:lookupError}=await supabase.from('shipments').select(SHIPMENT_ROW_SELECT)
       .eq('organization_id',profile.organization_id).eq('bill_of_lading_year',year);
      if(!lookupError)duplicate=((conflicts||[]) as Row[]).find(row=>sameShipmentUniqueKey(row,form,selected))||null;
     }catch(lookupError){console.warn('[ShipmentFirstPage] duplicate B/L lookup failed:',lookupError)}
    }
    setDuplicateShipment(duplicate);
    setMessage(duplicate
     ?'این بارنامه قبلاً با همین کشتیرانی و سال ثبت شده است. محموله موجود را باز کنید و اطلاعات یا اسناد را روی همان پرونده تکمیل کنید.'
     :'این شماره بارنامه با همین کشتیرانی و سال قبلاً ثبت شده است. فهرست محموله‌ها را بروزرسانی کنید و رکورد موجود را باز کنید.');
   }else setMessage(e?.message||'ذخیره محموله ناموفق بود');
  }finally{setBusy(false)}
 };
 const upload=async(files:FileList|null)=>{
  const selectedFiles=Array.from(files||[]);
  if(!selectedFiles.length||!selected)return setMessage('ابتدا محموله را ذخیره و انتخاب کنید.');
  if(!profile?.organization_id||!profile.id)return setMessage('اطلاعات کاربر برای ذخیره فایل آماده نیست.');
  setUploading(true);setMessage('در حال ذخیره امن اسناد در سایت...');
  let completed=0;const failed:string[]=[];
  try{
   if(isCloudflareD1AuthHost()){
    const folders=await listCloudflareFileManagerFolders();
    const shipmentFolder=folders.folders.find(folder=>folder.shipment_id===selected&&folder.folder_type==='shipment');
    const target=shipmentFolder?folders.folders.find(folder=>folder.parent_id===shipmentFolder.id&&folder.folder_type==='other'):null;
    if(!target)throw new Error('پوشه اسناد محموله در فایل‌منیجر پیدا نشد.');
    for(const file of selectedFiles){
     try{
      if(file.size<=0||file.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('حجم هر فایل باید حداکثر ۲۰ مگابایت باشد.');
      const lowerName=file.name.toLowerCase();
      const mime=(file.type||(lowerName.endsWith('.pdf')?'application/pdf':lowerName.endsWith('.png')?'image/png':(lowerName.endsWith('.jpg')||lowerName.endsWith('.jpeg'))?'image/jpeg':'application/octet-stream')).toLowerCase();
      if(!['application/pdf','image/jpeg','image/png'].includes(mime))throw new Error('فقط PDF و تصویرهای JPG یا PNG پشتیبانی می‌شوند.');
      const documentType=mime==='application/pdf'?'BILL_OF_LADING':'OTHER';
      const tags=uploadTags;
      const input={folderId:target.id,shipmentId:selected,documentType,documentName:file.name,tags,operationSections:[]};
      const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,input);
      await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey});
      completed++;
     }catch(error:any){failed.push(file.name+': '+(error?.message||'خطا در ذخیره فایل'));}
    }
    await loadDocs(selected);
    setMessage(completed+' سند در D1/تلگرام ذخیره و به محموله و فایل‌منیجر متصل شد.'+(failed.length?' خطا: '+failed.join(' · '):''));
    return;
   }
   const folder=await getDefaultShipmentUploadFolder(selected);
   for(const file of selectedFiles){
    let storagePath='';let documentCreated=false;
    try{
     if(file.size<=0||file.size>FILE_ARCHIVE_MAX_BYTES)throw new Error('حجم هر فایل باید حداکثر ۲۰ مگابایت باشد تا در تلگرام نیز قابل بازیابی باشد.');
     const lowerName=file.name.toLowerCase();
     const mime=(file.type||(lowerName.endsWith('.pdf')?'application/pdf':lowerName.endsWith('.png')?'image/png':(lowerName.endsWith('.jpg')||lowerName.endsWith('.jpeg'))?'image/jpeg':'application/octet-stream')).toLowerCase();
     if(!['application/pdf','image/jpeg','image/png'].includes(mime))throw new Error('فقط PDF و تصویرهای JPG یا PNG پشتیبانی می‌شوند.');
     storagePath=`${profile.organization_id}/${selected}/${crypto.randomUUID()}-${safeStorageFilename(file.name)}`;
     const {error:storageError}=await supabase.storage.from(BUCKET).upload(storagePath,file,{contentType:mime,cacheControl:'3600',upsert:false});
     if(storageError)throw new Error(`ذخیره امن فایل ناموفق بود: ${storageError.message}`);
     const {data:doc,error:docError}=await supabase.from('shipment_documents').insert({
      organization_id:profile.organization_id,shipment_id:selected,uploaded_by:profile.id,
      document_name:file.name,original_file_name:file.name,storage_path:storagePath,mime_type:mime,
      file_size_bytes:file.size,folder_id:folder.id,storage_backend:'supabase',
      telegram_archive_requested:true,extraction_status:'pending'
     }).select('id').single();
     if(docError||!doc)throw docError||new Error('ثبت سند محموله ناموفق بود.');
     documentCreated=true;
     if(uploadTags.length){
      const {error:tagError}=await supabase.from('file_manager_files')
       .update({tags:uploadTags,document_type:mime==='application/pdf'?'customs_document':'other'})
       .eq('organization_id',profile.organization_id).eq('shipment_document_id',doc.id);
      if(tagError)console.warn('[ShipmentFirstPage] document tags were not saved:',tagError);
     }
     completed++;
    }catch(error:any){
     if(storagePath&&!documentCreated)await supabase.storage.from(BUCKET).remove([storagePath]);
     failed.push(`${file.name}: ${error?.message||'خطا در ذخیره فایل'}`);
    }
   }
   await loadDocs(selected);
   setMessage(`${completed} سند در سایت ذخیره شد و برای آرشیو خودکار تلگرام در صف پس‌زمینه قرار گرفت.${failed.length?' خطا: '+failed.join(' · '):''}`);
  }catch(error:any){setMessage(error?.message||'ذخیره اسناد محموله ناموفق بود.')}
  finally{setUploading(false)}
 };
 const retryArchiveDocument=async(d:Doc)=>{
  if(d.storage_backend==='telegram'&&d.file_asset_id)return;
  if(!profile?.organization_id)return setMessage('سازمان کاربر مشخص نیست.');
  if(!d.storage_path||d.storage_path.startsWith('telegram://'))return setMessage('نسخه امن سایت برای این سند موجود نیست.');
  setUploading(true);setMessage('در حال بازگرداندن سند به صف آرشیو تلگرام...');
  try{
   const {data:mirror,error:mirrorLookupError}=await supabase.from('file_manager_files')
    .select('id,metadata').eq('organization_id',profile.organization_id)
    .eq('shipment_document_id',d.id).maybeSingle();
   if(mirrorLookupError)throw mirrorLookupError;
   if(mirror){
    const metadata:Record<string,unknown>=mirror.metadata&&typeof mirror.metadata==='object'&&!Array.isArray(mirror.metadata)?{...(mirror.metadata as Record<string,unknown>)}:{};
    delete metadata.legacyArchiveStatus;
    delete metadata.legacyArchiveError;
    delete metadata.legacyArchiveAttemptedAt;
    delete metadata.legacyArchiveAttempts;
    const {error:mirrorUpdateError}=await supabase.from('file_manager_files')
     .update({metadata}).eq('id',mirror.id).eq('organization_id',profile.organization_id);
    if(mirrorUpdateError)throw mirrorUpdateError;
   }
   const {error}=await supabase.from('shipment_documents').update({telegram_archive_requested:true})
    .eq('id',d.id).eq('organization_id',profile.organization_id);
   if(error)throw error;
   await loadDocs(selected);
   setMessage('سند به صف آرشیو خودکار تلگرام برگشت؛ نسخه امن سایت تا تأیید تلگرام حفظ می‌شود.');
  }catch(error:any){
   await loadDocs(selected);setMessage(error?.message||'ثبت مجدد درخواست آرشیو تلگرام ناموفق بود.');
  }finally{setUploading(false)}
 };
 const download=async(d:Doc)=>{
 if(d.storage_backend==='telegram'&&d.file_asset_id){
  try{
   const blob=await downloadTelegramArchivedFile(d.file_asset_id);
   const url=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=url;a.download=d.original_file_name||d.document_name||'document.bin';
   document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),2000);
   return;
  }catch(error){
   console.warn('[ShipmentFirstPage] Telegram download failed; falling back to retained Storage copy:',error);
  }
 }
 if(!d.storage_path||d.storage_path.startsWith('telegram://'))return setMessage('نسخه امن قابل دریافت نیست؛ آرشیو تلگرام نیز پاسخ نداد.');
 const{data,error}=await supabase.storage.from(BUCKET).createSignedUrl(d.storage_path,600);
 if(error)return setMessage(error.message||'دریافت نسخه امن فایل ناموفق بود.');
 window.open(data.signedUrl,'_blank','noopener,noreferrer');
};
 const passShip=async(passed:boolean)=>{if(!selected)return;setBusy(true);setMessage('');try{if(isCloudflareD1AuthHost())await setCloudflareShipmentShipPass(selected,passed);else{const{error:e}=await supabase.rpc('set_shipment_ship_pass',{p_shipment_id:selected,p_passed:passed});if(e)throw e;}setMessage(passed?'پاس کشتی ثبت شد.':'پاس کشتی لغو شد.');await load()}catch(e:any){setMessage(e?.message||'ثبت پاس کشتی انجام نشد')}finally{setBusy(false)}};
 const selectedRow=rows.find(r=>r.id===selected);
 const vessel=selectedRow?vessels.find(v=>v.id===selectedRow.vessel_id):vessels.find(v=>same(v.name,form.vessel));
 const openPre=selected?'/operations?tab=pre-declaration&shipmentId='+encodeURIComponent(selected):'/operations';
 const vesselSearch=selected?'/vessel-search?name='+encodeURIComponent(vessel?.name||form.vessel)+'&imo='+encodeURIComponent(vessel?.imo_number||form.imo)+'&bl='+encodeURIComponent(form.billOfLading):'#';
 return <main dir="rtl" className="shipment-first-page native-workflow-screen min-h-screen p-4 md:p-6" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-[1500px] mx-auto space-y-4">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs app-muted">مرحله ۱</div><h1 className="text-2xl font-black">شروع عملیات</h1><p className="text-xs app-muted mt-1">محموله، صاحب کالا، کشتی، وضعیت کشتی و اسناد محموله در یک مرحله.</p><div className="mt-2"><FormDraftIndicator status={formDraft.status} onSave={formDraft.saveDraftNow}/></div></div><div className="flex gap-2"><button onClick={()=>void load()} className="icon-btn" title="بروزرسانی"><RefreshCw size={16}/></button><button onClick={reset} className="px-4 py-2 rounded-xl border app-border"><Plus size={16} className="inline ml-1"/>محموله جدید</button></div></header>
  <nav className="shipment-mobile-stepper" aria-label="مراحل ثبت محموله">
   <div className="shipment-mobile-step is-active" aria-current="step"><span>۱</span><b>اطلاعات پایه</b></div>
   <i aria-hidden="true"/>
   <div className="shipment-mobile-step"><span>۲</span><b>اسناد</b></div>
   <i aria-hidden="true"/>
   <div className="shipment-mobile-step"><span>۳</span><b>تأیید نهایی</b></div>
  </nav>
  {selected&&selectedRow&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><ShieldCheck size={19}/><div><b>پاس کشتی · {selectedRow.display_name||selectedRow.bill_of_lading_no||'محموله انتخاب‌شده'}</b><div className="text-xs app-muted mt-1">{selectedRow.ship_passed?'پاس کشتی ثبت شده است.':'پس از تحویل کامل اسناد کشتیرانی، پاس کشتی را ثبت کنید.'}</div></div></div><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-xs font-bold ${selectedRow.ship_passed?'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300':'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{selectedRow.ship_passed?'پاس شده':'پاس نشده'}</span><button type="button" disabled={busy||(!selectedRow.ship_passed&&selectedRow.transport_documents_status!=='ready')} onClick={()=>void passShip(!selectedRow.ship_passed)} className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-bold disabled:opacity-40">{selectedRow.ship_passed?'لغو پاس کشتی':'ثبت پاس کشتی'}</button></div></div>{!selectedRow.ship_passed&&selectedRow.transport_documents_status!=='ready'&&<div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">برای ثبت پاس کشتی ابتدا اسناد حمل و کشتیرانی را تحویل گرفته و وضعیت «آماده است» را ثبت کنید.</div>}</section>}
  <section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="grid lg:grid-cols-4 gap-3">
   <label className="text-xs app-muted lg:col-span-2"><span className="flex items-center justify-between gap-2">صاحب کالا{renderShipmentFieldSourceButton('ownerName','صاحب کالا',String(clients.find(client=>client.id===form.ownerId)?.name||''))}</span><select value={form.ownerId} onChange={e=>set('ownerId',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب صاحب کالا</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}{c.national_id?' — '+c.national_id:''}</option>)}</select></label>
   <label className="text-xs app-muted lg:col-span-2"><span className="flex items-center justify-between gap-2">ثبت سفارش{renderShipmentFieldSourceButton('regNumber','شماره ثبت سفارش',String(registrationOrders.find(order=>order.id===form.registrationOrderId)?.order_number||''))}</span><select value={form.registrationOrderId} disabled={!form.ownerId || registrationOrders.length===0} onChange={e=>set('registrationOrderId',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">بدون اتصال به ثبت سفارش</option>{registrationOrders.filter(order=>order.client_id===form.ownerId&&(!order.is_closed||order.id===form.registrationOrderId)).map(order=><option key={order.id} value={order.id}>{order.order_number}{order.is_closed?' · نهایی شده':''}{order.currency?' · '+order.currency:''}</option>)}</select><span className="mt-1 block">چند محموله می‌توانند به یک ثبت سفارش متصل شوند؛ بانک و ابزار پرداخت از ثبت سفارش خوانده می‌شود.</span></label>
   <div className="lg:col-span-2 flex items-end"><Link to="/registration-orders" className="rounded-xl border app-border px-4 py-3 text-sm font-bold">مدیریت ثبت سفارش‌ها</Link></div>
  {!selected&&<div className="lg:col-span-4"><section className="rounded-2xl border-2 border-dashed app-border bg-[var(--surface)] p-4 sm:p-5">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><div className="flex items-center gap-2 font-black"><FileText size={18}/> بارگذاری سند برای ثبت محموله</div><p className="mt-1 text-xs app-muted">مثل PDF Studio فایل فوراً در مرورگر انتخاب و پیش‌نمایش می‌شود؛ هم‌زمان در فضای امن سایت ذخیره می‌شود و پس از ثبت محموله، آرشیو تلگرام از صف سرور و بدون معطل‌کردن صفحه انجام خواهد شد.</p></div>
    <div className="flex items-center gap-2">
     {isBillOfLadingFlagOwner&&<div className="max-w-xs"><label className="inline-flex items-center gap-2 rounded-xl border app-border px-3 py-2 text-xs font-bold"><input type="checkbox" checked={ownerRuntimeBillOfLadingEnabled} onChange={event=>setOwnerBillOfLadingRuntimeFlag(event.target.checked)}/>تحلیل خودکار پس از انتخاب صفحات (آزمایشی)</label><p className="mt-1 text-[10px] app-muted">پس از انتخاب صفحات و انتخاب مدل هوش مصنوعی، تحلیل همان نسخهٔ انتخاب‌شده خودکار شروع می‌شود.</p></div>}
     <button type="button" onClick={()=>shipmentFileInput.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white"><Upload size={16}/> انتخاب فایل بارنامه</button>
     <input ref={shipmentFileInput} type="file" accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" className="hidden" onChange={e=>{const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';void uploadStagedShipmentDocuments(files);}}/>
    </div>
   </div>
   {pendingDocuments.length>0&&<div className="mt-4 space-y-2">
    {pendingDocuments.map(document=><div key={document.id} className={`rounded-xl border p-3 ${selectedBillOfLadingId===document.id?'border-[var(--primary)] bg-[var(--surface-2)]':'app-border'}`}>
     <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
       {selectedBillOfLadingId===document.id?<CheckCircle2 className="text-[var(--primary)]" size={18}/>:<FileText size={18} className="app-muted"/>}
       <div className="min-w-0"><b className="block truncate text-sm">{document.displayName||document.name}</b><span className="text-[11px] app-muted">{(document.sizeBytes/1024/1024).toFixed(2)} MB · {document.pageCount} صفحه · {document.uploadStatus==='ready'?'آمادهٔ آرشیو':document.uploadStatus==='failed'?'ذخیره ناموفق':'در حال آماده‌سازی'}{document.sourcePageNumbers?.length?' · صفحات اصلی: '+document.sourcePageNumbers.join('، '):''}{document.isOriginalSource?' · فایل اصلی':''}</span></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
       <button type="button" onClick={()=>selectBillOfLadingDocument(document.id)} className={`rounded-lg px-3 py-2 text-xs font-bold ${selectedBillOfLadingId===document.id?'bg-[var(--primary)] text-white':'border app-border'}`}>{document.isOriginalSource&&document.pageCount>1?'انتخاب صفحات بارنامه':selectedBillOfLadingId===document.id?'بارنامه انتخاب‌شده':'انتخاب به‌عنوان بارنامه'}</button>
       <button type="button" disabled={document.mimeType==='application/pdf'&&pendingDocuments.some(item=>item.uploadStatus==='uploading')} onClick={()=>void previewPendingBillOfLading(document)} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40"><Eye size={14} className="inline ml-1"/>{document.mimeType==='application/pdf'?'ویرایش در PDF Studio':'نمایش'}</button>
      </div>
     </div>
     <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
      <label className="block text-xs"><span className="mb-1 block app-muted">نام نمایشی مستقل در فایل‌منیجر</span><input value={document.displayName} onChange={e=>setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,displayName:e.target.value,...(item.billOfLadingAutoAssigned?{billOfLadingPreviousDisplayName:e.target.value}:{})}:item))} className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/></label>
      <label className="block text-xs"><span className="mb-1 block app-muted">نوع سند</span><select value={document.documentType} onChange={e=>setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,documentType:e.target.value,...(item.billOfLadingAutoAssigned?{billOfLadingPreviousDocumentType:e.target.value}:{})}:item))} className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm">{SHIPMENT_UPLOAD_DOCUMENT_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
     </div>
     <label className="mt-2 block text-xs"><span className="mb-1 block app-muted">برچسب‌های همین فایل</span><input value={document.tags.join(', ')} onChange={e=>setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,tags:[...new Set(e.target.value.split(',').map(tag=>tag.trim()).filter(Boolean))].slice(0,20)}:item))} placeholder="فاکتور، قبض انبار، بیمه…" className="w-full rounded-lg border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/></label>
     <div className="mt-2 flex flex-wrap gap-x-3 gap-y-2">{SHIPMENT_OPERATION_SECTIONS.map(([value,label])=><label key={value} className="inline-flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={document.operationSections.includes(value)} onChange={e=>setPendingDocuments(previous=>previous.map(item=>item.id===document.id?{...item,operationSections:e.target.checked?[...new Set([...item.operationSections,value])]:item.operationSections.filter(section=>section!==value)}:item))}/>{label}</label>)}</div>
     <div className="text-[10px] app-muted mt-1">نام فایل اصلی برای حفظ سابقه تغییر نمی‌کند: {document.name}</div>
     {document.uploadStatus==='failed'&&<div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-600"><span>{document.uploadError||'ذخیره فایل ناموفق بود.'}</span><button type="button" onClick={()=>retryStagedShipmentDocument(document)} className="rounded-lg border border-rose-500/30 px-3 py-1.5 font-bold">تلاش دوباره برای ذخیره فایل</button></div>}{document.uploadStatus==='ready'&&<div className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">نسخه امن فایل ذخیره شد؛ با ثبت محموله، همین سند به محموله متصل و برای آرشیو تلگرام صف می‌شود.</div>}{document.extractedFields&&<div className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">اطلاعات این سند با AI استخراج شده و برای اتصال به محموله آماده است.</div>}
     {previewBillOfLadingId===document.id&&document.mimeType!=="application/pdf"&&<img alt={document.name} src={previewBillOfLadingUrl||document.previewUrl} className="mt-3 max-h-[420px] w-full rounded-xl border app-border bg-white object-contain"/>}
    </div>)}
    {pageSelectionDocumentId&&pendingDocuments.some(item=>item.id===pageSelectionDocumentId)&&<section className="rounded-2xl border-2 border-[var(--primary)]/30 bg-[var(--surface)] p-3 sm:p-4">
     <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-sm font-black">انتخاب صفحات بارنامه</h3><p className="mt-1 text-xs app-muted">فایل اصلی چندصفحه‌ای است. فقط صفحه‌هایی را علامت بزن که خودِ بارنامه هستند؛ بقیهٔ صفحات در فایل اصلی باقی می‌مانند.</p></div>
      <button type="button" onClick={()=>{setPageSelectionDocumentId('');setPageSelectionThumbnails([]);setSelectedPdfPageNumbers([]);}} className="rounded-lg border app-border px-3 py-2 text-xs">بستن</button>
     </div>
     <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold">انتخاب‌شده: {selectedPdfPageNumbers.length} صفحه</span>
      <button type="button" onClick={()=>setSelectedPdfPageNumbers(pageSelectionThumbnails.map(item=>item.pageNumber))} disabled={pageSelectionLoading||!pageSelectionThumbnails.length} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">انتخاب همه صفحات</button>
      <button type="button" onClick={()=>setSelectedPdfPageNumbers([])} disabled={!selectedPdfPageNumbers.length} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">پاک‌کردن انتخاب</button>
     </div>
     {pageSelectionLoading&&<div className="mt-3 flex items-center gap-2 text-xs app-muted"><Loader2 size={16} className="animate-spin"/>در حال آماده‌سازی پیش‌نمایش صفحات PDF…</div>}
     <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {pageSelectionThumbnails.map(page=>{
       const isSelected=selectedPdfPageNumbers.includes(page.pageNumber);
       return <button key={page.pageNumber} type="button" aria-pressed={isSelected} onClick={()=>toggleShipmentPdfPage(page.pageNumber)} className={'overflow-hidden rounded-xl border-2 text-right '+(isSelected?'border-[var(--primary)] bg-[var(--surface-2)]':'app-border bg-[var(--surface)]')}>
        <div className="flex items-center justify-between px-2 py-2 text-xs font-bold"><span>صفحه {page.pageNumber}</span>{isSelected?<CheckCircle2 size={17} className="text-[var(--primary)]"/>:<span className="app-muted">انتخاب</span>}</div>
        <img src={page.src} alt={'پیش‌نمایش صفحه '+page.pageNumber} loading="lazy" className="h-52 w-full bg-white object-contain p-1"/>
       </button>;
      })}
     </div>
     <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs app-muted">پس از تأیید، یک PDF جدید فقط از صفحات انتخابی ساخته می‌شود. فایل اصلی دست‌نخورده می‌ماند.</span>
      <button type="button" disabled={pageSelectionLoading||creatingBillOfLadingPages||!selectedPdfPageNumbers.length} onClick={()=>void createSelectedBillOfLadingFromPages()} className="rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-black text-white disabled:opacity-40">
       {creatingBillOfLadingPages?<><Loader2 size={16} className="inline ml-1 animate-spin"/>در حال ساخت بارنامه…</>:<>تأیید صفحات و ساخت بارنامه</>}
      </button>
     </div>
    </section>}
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)] p-3">
     <div className="min-w-[220px] flex-1 text-xs app-muted">PDF چندصفحه‌ای ابتدا صفحه‌به‌صفحه نمایش داده می‌شود. فقط صفحات انتخابی به نسخهٔ بارنامه تبدیل و برای تحلیل ارسال می‌شوند؛ فایل اصلی بدون تغییر در آرشیو تلگرام حفظ می‌شود. AI اطلاعات را فقط به‌صورت پیش‌نویس وارد فرم می‌کند.</div>
     <label className="flex min-w-[220px] items-center gap-2 text-xs">
      <span className="app-muted shrink-0">مدل هوش مصنوعی</span>
      <select value={aiProviderChosen?aiProvider:''} onChange={event=>{const provider=event.target.value as 'cloudflare'|'groq'|'openai'|'gemini';setAiProvider(provider);setAiProviderChosen(true);if(billOfLadingAutoLabelEnabled&&selectedBillOfLadingId){const selectedDocument=pendingDocuments.find(item=>item.id===selectedBillOfLadingId);if(selectedDocument)extractBillOfLadingRef.current(selectedDocument,provider)}}} disabled={!!extractingBillOfLadingId} className="min-h-10 min-w-0 flex-1 rounded-lg border app-border bg-[var(--surface)] px-2">
       <option value="" disabled>انتخاب ارائه‌دهندهٔ هوش مصنوعی</option>
       <option value="cloudflare">Cloudflare AI · Mistral Vision (رایگان)</option>
       <option value="groq">Groq · Qwen Vision (نیازمند GROQ_API_KEY)</option>
       <option value="openai">OpenAI (نیازمند کلید API)</option>
       <option value="gemini">Google Gemini (نیازمند کلید API)</option>
      </select>
     </label>
     {!aiProviderChosen&&<div className="w-full text-xs text-amber-600">برای شروع تحلیل، ابتدا مدل را انتخاب کن؛ تا قبل از انتخاب تو هیچ فایلی به ارائه‌دهندهٔ هوش مصنوعی ارسال نمی‌شود.</div>}
     <button type="button" disabled={!selectedBillOfLadingId||!!extractingBillOfLadingId||!aiProviderChosen} onClick={()=>void extractSelectedBillOfLading()} className="rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-black text-white disabled:opacity-50">
      {extractingBillOfLadingId?<><Loader2 className="inline ml-1 animate-spin" size={16}/>در حال تحلیل سند...</>:<><Sparkles className="inline ml-1" size={16}/>تحلیل بارنامه با هوش مصنوعی</>}
     </button>
    </div>
   </div>}
   {pendingDocuments.length===0&&<div className="mt-3 text-xs app-muted">هنوز فایلی انتخاب نشده است. این مرحله اختیاری است و می‌توانی اطلاعات را دستی هم وارد کنی.</div>}
  </section></div>}
   <label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">کشتیرانی{renderShipmentFieldSourceButton('shippingLine','کشتیرانی',form.shippingLine)}</span><select value={form.shippingLine} onChange={e=>chooseLine(e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب کشتیرانی</option>{lines.map(l=><option key={l.id} value={l.name}>{l.name_fa||l.name}</option>)}</select></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">B/L{renderShipmentFieldSourceButton('billOfLading','شماره بارنامه',form.billOfLading)}</span><input value={form.billOfLading} onChange={e=>set('billOfLading',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>
   <label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">سال B/L{renderShipmentFieldSourceButton('billOfLadingYear','سال بارنامه',form.year)}</span><input value={form.year} onChange={e=>set('year',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">Voyage{renderShipmentFieldSourceButton('voyageNo','شماره سفر',form.voyage)}</span><input value={form.voyage} onChange={e=>set('voyage',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>
   <label className="text-xs app-muted lg:col-span-2"><span className="flex items-center justify-between gap-2">کشتی{renderShipmentFieldSourceButton('vesselName','نام کشتی',form.vessel)}</span><input list="operations-vessels" value={form.vessel} onChange={e=>chooseVessel(e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/><datalist id="operations-vessels">{vessels.map(v=><option key={v.id} value={v.name}/>)}</datalist></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">IMO{renderShipmentFieldSourceButton('imo','شماره IMO',form.imo)}</span><input value={form.imo} onChange={e=>set('imo',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">پرچم ISO-2{renderShipmentFieldSourceButton('flag','پرچم کشتی',form.flag)}</span><input value={form.flag} onChange={e=>set('flag',e.target.value.toUpperCase())} maxLength={2} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>
   <label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">بندر مبدأ{renderShipmentFieldSourceButton('originPort','بندر مبدأ',form.originPort)}</span><input value={form.originPort} onChange={e=>set('originPort',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">بندر مقصد{renderShipmentFieldSourceButton('destinationPort','بندر مقصد',form.destinationPort)}</span><input value={form.destinationPort} onChange={e=>set('destinationPort',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">تعداد{renderShipmentFieldSourceButton('count','تعداد محموله',form.count)}</span><input value={form.count} onChange={e=>set('count',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">واحد{renderShipmentFieldSourceButton('unit','واحد محموله',form.unit)}</span><input value={form.unit} onChange={e=>set('unit',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>
   <label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">وزن خالص kg{renderShipmentFieldSourceButton('net','وزن خالص',form.net)}</span><input value={form.net} onChange={e=>set('net',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">وزن ناخالص kg{renderShipmentFieldSourceButton('gross','وزن ناخالص',form.gross)}</span><input value={form.gross} onChange={e=>set('gross',e.target.value)} dir="ltr" className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>
   <label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">وضعیت کشتی{renderShipmentFieldSourceButton('currentStatus','وضعیت کشتی',statuses.find(item=>item[0]===form.status)?.[1]||form.status)}</span><select value={form.status} onChange={e=>set('status',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3">{statuses.map(s=><option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">موقعیت فعلی کشتی{renderShipmentFieldSourceButton('currentLocation','موقعیت فعلی کشتی',form.location)}</span><input value={form.location} onChange={e=>set('location',e.target.value)} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>{form.status==='completed'&&<><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">اسناد حمل و قبض انبار{renderShipmentFieldSourceButton('transportDocumentsStatus','آمادگی اسناد حمل',form.transportDocumentsStatus==='ready'?'ready':'not_ready')}</span><select value={form.transportDocumentsStatus} onChange={e=>set('transportDocumentsStatus',e.target.value as 'not_ready'|'ready')} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="not_ready">آماده نیست</option><option value="ready">آماده است</option></select></label><label className="text-xs app-muted"><span className="flex items-center justify-between gap-2">صورتحساب ترخیصیه{renderShipmentFieldSourceButton('releaseInvoicePaymentStatus','وضعیت پرداخت ترخیصیه',form.releaseInvoicePaymentStatus==='paid'?'paid':'unpaid')}</span><select value={form.releaseInvoicePaymentStatus} onChange={e=>set('releaseInvoicePaymentStatus',e.target.value as 'unpaid'|'paid')} className="w-full mt-1 rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="unpaid">پرداخت نشده</option><option value="paid">پرداخت شده</option></select></label></>}
   <div className="lg:col-span-4 flex flex-wrap gap-2 pt-2"><button disabled={busy||pendingDocuments.some(document=>document.uploadStatus!=='ready')} onClick={()=>void save()} className="px-6 py-3 rounded-xl bg-[var(--primary)] text-white font-black"><Save size={16} className="inline ml-2"/>{busy?'در حال ذخیره...':hasPendingUploads?'در حال بارگذاری فایل...':'ذخیره شروع عملیات'}</button>{selected&&<Link to={openPre} className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold">مرحله ۲ · ورود اطلاعات قبض انبار</Link>}</div>
  </div></section>
   {selected&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <div>
      <div className="font-black">اسناد محموله</div>
      <div className="text-xs app-muted mt-1">اسناد مستقیماً به همین Shipment متصل می‌شوند.</div>
     </div>
     <div className="flex items-center gap-2">
      <AddReminderButton entityType="shipments" entityId={selected} defaultTitle={`پیگیری محموله ${selectedRow?.display_name||selectedRow?.bill_of_lading_no||''}`}/>
      <Link to={'/file-manager?shipmentId='+selected} className="px-4 py-2.5 rounded-xl border app-border font-bold text-sm">بازکردن پوشه فایل‌منیجر</Link>
      <input value={uploadTagInput} onChange={e=>setUploadTagInput(e.target.value)} disabled={uploading} placeholder="برچسب سندها (با ویرگول)" className="max-w-48 px-3 py-2 rounded-xl border app-border bg-[var(--surface)] text-xs"/>
      <label className="cursor-pointer px-4 py-2.5 rounded-xl bg-blue-600 text-white font-bold">
       <Upload size={16} className="inline ml-1"/>{uploading?'در حال ذخیره امن...':'انتخاب و ذخیره فایل'}
       <input type="file" accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" multiple className="hidden" disabled={uploading} onChange={e=>{void upload(e.target.files);e.currentTarget.value=''}}/>
      </label>
     </div>
    </div>
    {docs.length===0?<div className="py-8 text-center app-muted">هنوز سندی برای این محموله ثبت نشده است.</div>:<div className="grid md:grid-cols-2 gap-2 mt-4">{docs.map(d=><div key={d.id} className="rounded-xl border app-border p-3 flex items-center justify-between gap-3"><div className="min-w-0"><b className="block truncate text-sm">{d.document_name}</b><span className="text-[10px] app-muted">{Math.round(d.file_size_bytes/1024)} KB · {d.storage_backend==='telegram'&&d.file_asset_id?'آرشیو تلگرام آماده است':d.telegram_archive_requested?'نسخه امن سایت · در صف آرشیو تلگرام':'نسخه امن سایت'}</span></div><div className="flex shrink-0 items-center gap-2">{(d.storage_backend!=='telegram'||!d.file_asset_id)&&<button type="button" onClick={()=>void retryArchiveDocument(d)} className="rounded-lg border app-border px-2.5 py-2 text-[11px] font-bold">ارسال به تلگرام</button>}<button onClick={()=>void download(d)} className="icon-btn" title="باز کردن"><Download size={16}/></button></div></div>)}</div>}
   </section>}
  {message&&<div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">{message}</div>}
   {duplicateShipment&&<section className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-3">
    <div className="font-bold text-sm">محموله تکراری پیدا شد</div>
    <div className="text-sm">{duplicateShipment.display_name||'محموله موجود'} · {duplicateShipment.shipping_line||'بدون نام کشتیرانی'} · B/L <b dir="ltr">{duplicateShipment.bill_of_lading_no}</b> · سال {duplicateShipment.bill_of_lading_year||'—'}</div>
    <div className="text-xs app-muted">هر بارنامه برای هر کشتیرانی و سال فقط یک‌بار ثبت می‌شود. فایل‌های انتخاب‌شده در این فرم تا زمان بازماندن صفحه حفظ می‌شوند.</div>
    <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>{edit(duplicateShipment);setMessage('محموله موجود باز شد. می‌توانید اطلاعات آن را اصلاح و اسناد انتخاب‌شده را به همین پرونده متصل کنید.')}} className="rounded-xl bg-[var(--primary)] px-4 py-2.5 text-white text-sm font-bold">باز کردن محموله موجود</button><button type="button" onClick={()=>setDuplicateShipment(null)} className="rounded-xl border app-border px-4 py-2.5 text-sm">بستن پیام</button></div>
   </section>}
  {selected&&vessel&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Ship size={19}/><b>بررسی وضعیت کشتی</b></div><Link to={vesselSearch} className="px-4 py-2 rounded-xl border app-border font-bold text-sm"><ExternalLink size={15} className="inline ml-1"/>جستجوی اطلاعات کشتی</Link></div><div className="grid md:grid-cols-6 gap-3 mt-3 text-sm"><div><span className="app-muted text-xs">کشتی</span><b className="block mt-1">{vessel.name}</b></div><div><span className="app-muted text-xs">IMO</span><b className="block mt-1" dir="ltr">{vessel.imo_number||'—'}</b></div><div><span className="app-muted text-xs">پرچم</span><b className="block mt-1">{vessel.flag_code||'—'}</b></div><div><span className="app-muted text-xs">وضعیت</span><b className="block mt-1">{statuses.find(x=>x[0]===selectedRow?.current_status)?.[1]||selectedRow?.current_status||'—'}</b></div><div><span className="app-muted text-xs">موقعیت</span><b className="block mt-1">{selectedRow?.current_location||'—'}</b></div><div><span className="app-muted text-xs">B/L</span><b className="block mt-1" dir="ltr">{selectedRow?.bill_of_lading_no||form.billOfLading||'—'}</b></div>{selectedRow?.current_status==='completed'&&<><div><span className="app-muted text-xs">اسناد حمل و قبض انبار</span><b className="block mt-1">{selectedRow.transport_documents_status==='ready'?'آماده است':'آماده نیست'}</b></div><div><span className="app-muted text-xs">صورتحساب ترخیصیه</span><b className="block mt-1">{selectedRow.release_invoice_payment_status==='paid'?'پرداخت شده':'پرداخت نشده'}</b></div></>}</div></section>}
  
  <section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex items-center justify-between mb-3"><b>محموله‌های ثبت‌شده</b><span className="text-xs app-muted">{rows.length} محموله</span></div>{rows.length===0?<div className="py-10 text-center app-muted">هنوز محموله‌ای ثبت نشده است.</div>:<div className="space-y-2">{rows.map(r=><button key={r.id} onClick={()=>edit(r)} className={'w-full text-right rounded-xl border p-3 '+(selected===r.id?'border-[var(--primary)] bg-[var(--surface-2)]':'app-border bg-[var(--surface)]')}><div className="flex justify-between gap-3"><div><b>{r.display_name||'محموله'}</b><div className="text-xs app-muted mt-1">{r.shipping_line||'—'} · B/L {r.bill_of_lading_no||'—'} · گمرک: {customsOffices.find(o=>o.id===r.customs_office_id)?.name||'تعیین نشده'}</div></div><span className="text-xs app-muted">{statuses.find(x=>x[0]===r.current_status)?.[1]||r.current_status}</span></div></button>)}</div>}</section>
 {selectedRow&&<ShipmentStageCosts stage="STAGE_1_SHIPMENT" shipmentId={selected} shipment={selectedRow}/>} 
{shipmentFieldSourcePreview&&<div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="پیش‌نمایش منبع فیلد مرحله اول"><section className="max-h-[92vh] w-full max-w-3xl overflow-auto rounded-2xl bg-[var(--surface)] p-4"><div className="flex items-center justify-between gap-2"><div><b>منبع فیلد: {shipmentFieldSourcePreview.fieldLabel}</b><p className="mt-1 text-xs app-muted">{shipmentFieldSourcePreview.documentName} · صفحه {shipmentFieldSourcePreview.pageNumber}</p></div><button type="button" onClick={()=>setShipmentFieldSourcePreview(null)} className="rounded-lg border app-border p-2">بستن</button></div><img src={shipmentFieldSourcePreview.image} alt="کادر منبع فیلد در صفحه PDF" className="mx-auto mt-3 max-h-[65vh] max-w-full rounded-lg border app-border object-contain"/><blockquote className="mt-3 rounded-lg bg-[var(--surface-2)] p-3 text-sm leading-7" dir="auto">«{shipmentFieldSourcePreview.quote}»</blockquote></section></div>}</div></main>
};
