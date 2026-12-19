import React,{useCallback,useEffect,useMemo,useRef,useState}from'react';
import{Download,Eye,FileSearch,FileText,Image as ImageIcon,Loader2,RefreshCw,Search,Upload,X,Check,ShieldCheck}from'lucide-react';
import{useSearchParams}from'react-router-dom';
import{AddReminderButton}from'../features/reminders/AddReminderButton';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();
import { PdfPageSelector, type PdfPageSelectorItem } from '../components/PdfPageSelector';
import { PDF_PAGE_SELECTOR_UPLOADS_ENABLED } from '../lib/pdfPageSelectorFeature';
import { buildPdfPageSelection, createSelectedPdfBytes, validatePdfPageSelection, type PdfPageSelectionEntry } from '../lib/pdfPageSelection';
import { isCloudflareD1AuthHost } from '../lib/recoveryHost';
import PdfDocumentViewer from'../components/PdfDocumentViewer';
import{downloadCloudflareFileManagerFile,listCloudflareFileManagerFolders,createCloudflareFileManagerUploadIdempotencyKey,uploadCloudflareFileManagerFile,saveCloudflareFileManagerPageSelection}from'../lib/cloudflareFileManager';
import{extractDocumentText}from'../lib/documentTextExtraction';
import{parsePreDeclarationDocumentText,toPreDeclarationExtractionRows}from'../lib/preDeclarationLocalExtraction';
import{extractProformaInvoiceIdentity,normalizeDocumentExtractionDigits}from'../lib/customsDocumentExtraction';

type Shipment={id:string;case_id:string|null;bill_of_lading_no:string|null;vessel_name:string;quantity:number|null;quantity_unit:string;cargo_owner:string;cargo_description:string;display_name:string;customs_office_id:string|null;customs_office_label:string;customs_regime_label:string};
type Doc={id:string;shipment_id:string|null;document_type:string|null;document_number:string|null;issue_date:string|null;issue_date_shamsi:string|null;invoice_amount:number|null;invoice_currency:string|null;original_name:string;display_name:string|null;storage_path:string|null;mime_type:string|null;size_bytes:number|null;status:string;source: 'shipment_documents' | 'customs_documents';storage_backend:string;file_asset_id:string|null;folder_id:string|null;created_at:string;telegram_archive_requested?:boolean;pageSelection?:PdfPageSelectionEntry[]};
type StagedCustomsDocumentUpload={id:string;shipmentId:string;file:File;pages:PdfPageSelectorItem[];pageSelection?:PdfPageSelectionEntry[];pageLoading:boolean;pageError?:string};
type ExtractedField={key:string;label:string;value:string;page:number;source:string;confidence:number};
type Office={id:string;code:string;name:string;city:string;is_active:boolean};
const TYPES:{v:string;l:string}[]=[
 {v:'PROFORMA_INVOICE',l:'پروفرما'},{v:'COMMERCIAL_INVOICE',l:'کامرشال اینویس'},{v:'PACKING_LIST',l:'پکینگ لیست'},
 {v:'BILL_OF_LADING',l:'بارنامه / B/L'},{v:'DELIVERY_ORDER',l:'ترخیصیه'},{v:'WAREHOUSE_RECEIPT',l:'قبض انبار'},
 {v:'IMPORT_LICENSE',l:'ثبت سفارش'},{v:'CERTIFICATE_OF_ORIGIN',l:'گواهی مبدأ'},{v:'INSPECTION_CERTIFICATE',l:'گواهی بازرسی'},
 {v:'INSURANCE_POLICY',l:'بیمه‌نامه'},{v:'SATA_PAYMENT_DOC',l:'اسناد ساتا'},{v:'TECHNICAL_SPEC_CATALOG',l:'آنالیز / کاتالوگ'},
 {v:'POWER_OF_ATTORNEY',l:'وکالت‌نامه'},{v:'CUSTOMS_DECLARATION_PRINT',l:'اظهارنامه / کوتاژ'},{v:'OTHER',l:'سایر اسناد'},
];
const REQUIRED=['PROFORMA_INVOICE','COMMERCIAL_INVOICE','PACKING_LIST','BILL_OF_LADING','CERTIFICATE_OF_ORIGIN'];
const REGIMES:Record<string,string>={import_definitive:'واردات قطعی',export_definitive:'صادرات قطعی',temporary_export:'صادرات موقت',import_temporary:'ورود موقت',temporary_processing:'ورود موقت برای پردازش',external_transit:'ترانزیت خارجی',internal_transit:'ترانزیت داخلی',re_export:'مرجوعی / اعاده به خارج',re_import:'ورود مجدد',cabotage:'کابوتاژ',customs_warehouse:'ورود به انبار گمرکی',free_zone:'رویه منطقه آزاد',other:'سایر رویه‌ها'};
const inferType=(name:string)=>{const n=name.toLowerCase();if(/proforma|pro forma|پروفرما|پروفورما/.test(n))return'PROFORMA_INVOICE';if(/commercial|سیاهه|کامرشال|invoice/.test(n))return'COMMERCIAL_INVOICE';if(/packing|pack list|عدل|بسته بند|پکینگ/.test(n))return'PACKING_LIST';if(/bill of lading|\bb.?l\b|بارنامه/.test(n))return'BILL_OF_LADING';if(/delivery order|ترخیصیه/.test(n))return'DELIVERY_ORDER';if(/warehouse|قبض انبار/.test(n))return'WAREHOUSE_RECEIPT';if(/import license|order registration|ثبت سفارش/.test(n))return'IMPORT_LICENSE';if(/origin|گواهی مبدأ|گواهی مبدا/.test(n))return'CERTIFICATE_OF_ORIGIN';if(/inspection|sgs|بازرسی/.test(n))return'INSPECTION_CERTIFICATE';if(/insurance|بیمه/.test(n))return'INSURANCE_POLICY';if(/sata|ساتا|bank|بانک/.test(n))return'SATA_PAYMENT_DOC';if(/catalog|technical|آنالیز|کاتالوگ/.test(n))return'TECHNICAL_SPEC_CATALOG';if(/power|attorney|وکالت/.test(n))return'POWER_OF_ATTORNEY';if(/declaration|اظهارنامه|کوتاژ/.test(n))return'CUSTOMS_DECLARATION_PRINT';return'OTHER'};
const fileName=(d:Doc)=>String(d.original_name||d.display_name||d.storage_path?.split('/').pop()||'سند بدون نام').replace(/^[0-9a-f-]{36}-/i,'');
const label=(type:string|null)=>TYPES.find(x=>x.v===type?.toUpperCase())?.l||'سند';
const isImage=(d:Doc)=>/^image\//i.test(d.mime_type||'')||/\.(jpe?g|png|webp)$/i.test(fileName(d));
const isPdf=(d:Doc)=>String(d.mime_type||'').toLowerCase().includes('pdf')||fileName(d).toLowerCase().endsWith('.pdf');
const sizeText=(n:number|null)=>!n?'':n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const numberText=(v:string)=>normalizeDocumentExtractionDigits(v).replace(/[٬,\s]/g,'').trim();
const parseCustomsDocumentPageSelection=(value:unknown):PdfPageSelectionEntry[]=>{try{const parsed=typeof value==='string'?JSON.parse(value):value;return Array.isArray(parsed)&&parsed.length?validatePdfPageSelection(parsed,10000):[]}catch{return[]}};
const jsonRequest=async<T=any>(path:string,init:RequestInit={}):Promise<T>=>{
 let response:Response;try{response=await fetch(path,{...init,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers}})}catch{throw new Error('ارتباط با Worker کلادفلر برقرار نشد. اتصال سایت را بررسی کنید.')}
 const body=await response.json().catch(()=>null) as any;
 if(!response.ok||!body||body.ok===false)throw new Error(body?.error||'درخواست به Cloudflare D1 ناموفق بود ('+response.status+').');
 return body as T;
};
const fieldLabels:Record<string,string>={vesselType:'نوع کشتی',regNumber:'شماره ثبت سفارش',regDate:'تاریخ ثبت سفارش',packageCount:'تعداد',warehouseReceiptNo:'شماره قبض انبار',warehouseReceiptDate:'تاریخ قبض انبار',cargoDescription:'شرح کالا',originCountry:'کشور مبدأ',transactionCountry:'کشور طرف معامله',deliveryTerm:'شرایط تحویل',invoiceAmount:'مبلغ فاکتور',invoiceCurrency:'ارز',dutyRate:'ماخذ حقوق ورودی',tariffCode:'کد تعرفه',netWeight:'وزن خالص',grossWeight:'وزن ناخالص',billOfLading:'شماره بارنامه',sataCode:'کد ساتا',insuranceIrr:'مبلغ بیمه'};

export const CustomsDocumentManagerPage:React.FC=()=>{
 const[params,setParams]=useSearchParams();
 const requestedId=params.get('shipmentId')||'';
 const[shipments,setShipments]=useState<Shipment[]>([]);
 const[shipmentId,setShipmentId]=useState(requestedId);
 const[docs,setDocs]=useState<Doc[]>([]);
 const[q,setQ]=useState('');
 const[type,setType]=useState('');
 const[busy,setBusy]=useState(false);
 const[uploading,setUploading]=useState(false);
 const[stagedUploads,setStagedUploads]=useState<StagedCustomsDocumentUpload[]>([]);
 const[pageSelectorOpenId,setPageSelectorOpenId]=useState('');
 const[error,setError]=useState('');
 const[message,setMessage]=useState('');

 const[tagInput,setTagInput]=useState('');
 const[selected,setSelected]=useState<Doc|null>(null);
 const[previewUrl,setPreviewUrl]=useState('');
 const[extracting,setExtracting]=useState<Doc|null>(null);
 const[extractProgress,setExtractProgress]=useState('');
 const[extracted,setExtracted]=useState<ExtractedField[]>([]);
 const[metadataDoc,setMetadataDoc]=useState<Doc|null>(null);
 const[metadataBusy,setMetadataBusy]=useState(false);
 const[metadataForm,setMetadataForm]=useState({document_type:'',document_number:'',issue_date:'',issue_date_shamsi:'',invoice_amount:'',invoice_currency:''});
 const[inputRef]=useState(()=>React.createRef<HTMLInputElement>());
 const selectedRequest=useRef(0);
 const selectedShipmentRef=useRef(shipmentId);
 selectedShipmentRef.current=shipmentId;
 const tags=useMemo(()=>[...new Set(tagInput.split(',').map(x=>x.trim()).filter(Boolean))].slice(0,20),[tagInput]);
 const current=shipments.find(x=>x.id===shipmentId)||null;
 const filtered=useMemo(()=>docs.filter(d=>{const n=fileName(d),t=(d.document_type||inferType(n)).toUpperCase();return(!type||t===type)&&(!q||(n+' '+label(t)).toLocaleLowerCase().includes(q.toLocaleLowerCase()))}),[docs,q,type]);
 const missing=REQUIRED.filter(t=>!docs.some(d=>(d.document_type||inferType(fileName(d))).toUpperCase()===t));
 const hasArchive=(d:Doc)=>Boolean(d.file_asset_id);

 const loadShipments=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const result=await jsonRequest<{items:any[]}>('/api/shipments?limit=200&offset=0');
   let items=Array.isArray(result.items)?result.items:[];
   if(requestedId&&!items.some(x=>x.id===requestedId)){
    try{const one=await jsonRequest<{shipment:any}>('/api/shipments/'+encodeURIComponent(requestedId));if(one.shipment)items=[one.shipment,...items]}catch{}
   }
   const rows:Shipment[]=items.map(x=>({id:String(x.id),case_id:x.case_id||null,bill_of_lading_no:x.bill_of_lading_no||null,vessel_name:x.vessel_name||'',quantity:x.cargo_count==null?null:Number(x.cargo_count),quantity_unit:x.cargo_count_unit||'',cargo_owner:x.client_name||'',cargo_description:x.cargo_description||'',display_name:x.display_name||'محموله',customs_office_id:x.customs_office_id||null,customs_office_label:'در حال دریافت اطلاعات گمرکی…',customs_regime_label:REGIMES[x.customs_regime]||'رویه انتخاب نشده'}));
   setShipments(rows);
   const chosen=rows.some(x=>x.id===selectedShipmentRef.current)?selectedShipmentRef.current:requestedId&&rows.some(x=>x.id===requestedId)?requestedId:rows[0]?.id||'';
   if(chosen!==selectedShipmentRef.current)setShipmentId(chosen);
   if(!chosen)setMessage('هیچ محموله‌ای برای این سازمان ثبت نشده است.');
  }catch(e){setError(e instanceof Error?e.message:'دریافت محموله‌ها از D1 ناموفق بود.')}
  finally{setBusy(false)}
 },[requestedId]);

 const loadDocs=useCallback(async(id:string)=>{
  if(!id){setDocs([]);return}
  const seq=++selectedRequest.current;setBusy(true);setError('');
  try{
   const result=await jsonRequest<any>('/api/pre-declaration/'+encodeURIComponent(id));
   if(seq!==selectedRequest.current)return;
   const nextDocs:Doc[]=(result.documents||[]).map((d:any)=>({
    id:String(d.id),shipment_id:d.shipment_id||id,document_type:d.document_type||null,document_number:d.document_number||null,
    issue_date:d.issue_date||null,issue_date_shamsi:d.issue_date_shamsi||null,invoice_amount:d.invoice_amount==null?null:Number(d.invoice_amount),
    invoice_currency:d.invoice_currency||d.currency||null,original_name:d.original_file_name||d.original_name||d.document_name||'سند',
    display_name:d.document_name||d.display_name||d.original_name||null,storage_path:d.storage_path||null,mime_type:d.mime_type||null,
    size_bytes:d.size_bytes==null?null:Number(d.size_bytes),status:d.status||d.extraction_status||'registered',
    source:d.source==='customs_documents'?'customs_documents':'shipment_documents',
    storage_backend:d.file_asset_id?'telegram':String(d.storage_backend||'legacy'),file_asset_id:d.file_asset_id||null,
    folder_id:d.folder_id||null,created_at:d.created_at||'',telegram_archive_requested:d.telegram_archive_requested===true,pageSelection:parseCustomsDocumentPageSelection(d.customs_document_manager_page_selection),
   })).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
   setDocs(nextDocs);
   const officeRows=(result.offices||[]) as Office[];
   const officeId=result.shipment?.customs_office_id||result.saved?.customs_office_id||null;
   const office=officeRows.find(o=>o.id===officeId);
   setShipments(previous=>previous.map(s=>s.id===id?{...s,customs_office_id:officeId,customs_office_label:office? `\${office.code} · \${office.name} — \${office.city}`:'گمرک هنوز انتخاب نشده',customs_regime_label:REGIMES[result.shipment?.case_customs_regime||result.saved?.customs_regime]||'رویه انتخاب نشده',cargo_description:result.saved?.cargo_description||result.shipment?.cargo_description||s.cargo_description}:s));
  }catch(e){if(seq===selectedRequest.current)setError(e instanceof Error?e.message:'دریافت اسناد محموله از D1 ناموفق بود.')}
  finally{if(seq===selectedRequest.current)setBusy(false)}
 },[]);
 useEffect(()=>{void loadShipments()},[loadShipments]);
 useEffect(()=>{if(shipmentId){setParams(p=>{const next=new URLSearchParams(p);next.set('shipmentId',shipmentId);return next},{replace:true});void loadDocs(shipmentId)}else setDocs([])},[shipmentId,loadDocs,setParams]);
 useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl]);

 const refresh=async()=>{await loadShipments();if(shipmentId)await loadDocs(shipmentId)};
 const uploadImmediately=async(files:File[])=>{
  if(!files.length||!current)return;
  setUploading(true);setError('');setMessage('در حال اتصال فایل‌ها به محموله و آرشیو تلگرام…');
  const failures:string[]=[];let completed=0;
  try{
   const folderResult=await listCloudflareFileManagerFolders();
   const shipmentFolder=folderResult.folders.find(f=>f.shipment_id===current.id&&f.folder_type==='shipment');
   const target=shipmentFolder?folderResult.folders.find(f=>f.parent_id===shipmentFolder.id&&f.folder_type==='other'):null;
   if(!target)throw new Error('پوشهٔ اسناد این محموله در فایل‌منیجر D1 پیدا نشد.');
   for(const file of files){
    try{
     const mime=(file.type||(/\.pdf$/i.test(file.name)?'application/pdf':/\.(jpe?g)$/i.test(file.name)?'image/jpeg':/\.png$/i.test(file.name)?'image/png':'')).toLowerCase();
     if(!['application/pdf','image/jpeg','image/png'].includes(mime))throw new Error('فقط PDF و تصویر JPG/PNG پشتیبانی می‌شود.');
     if(file.size<=0||file.size>20*1024*1024)throw new Error('حجم فایل باید حداکثر ۲۰ مگابایت باشد.');
     const documentType=inferType(file.name);
     const input={folderId:target.id,shipmentId:current.id,documentType,documentName:file.name,tags,operationSections:[] as string[]};
     const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,input);
     await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey});completed++;
    }catch(e){failures.push(file.name+': '+(e instanceof Error?e.message:'آپلود ناموفق بود'))}
   }
   await loadDocs(current.id);
   setMessage(completed+' فایل در D1 ثبت و در آرشیو تلگرام ذخیره شد.'+(failures.length?' موارد ناموفق: '+failures.join('؛ '):''));
  }catch(e){setError(e instanceof Error?e.message:'آپلود فایل ناموفق بود.')}
  finally{setUploading(false)}
 };

 const isPdfUploadFile=(file:File)=>String(file.type||'').toLowerCase()==='application/pdf'||/\.pdf$/i.test(file.name);
 const upload=async(files:File[])=>{
  if(!files.length||!current)return;
  if(PDF_PAGE_SELECTOR_UPLOADS_ENABLED&&isCloudflareD1AuthHost()){
   const staged=files.map(file=>({id:crypto.randomUUID(),shipmentId:current.id,file,pages:[],pageLoading:false} satisfies StagedCustomsDocumentUpload));
   setStagedUploads(previous=>[...previous,...staged]);
   setMessage(staged.length+' فایل برای انتخاب صفحات مربوط آماده شد. PDF اصلی بعد از تأیید کامل و بدون تغییر آرشیو می‌شود.');
   setError('');
   return;
  }
  await uploadImmediately(files);
 };
 const openStagedPageSelector=async(id:string)=>{
  const staged=stagedUploads.find(item=>item.id===id);
  if(!staged||!isPdfUploadFile(staged.file))return;
  if(pageSelectorOpenId===id){setPageSelectorOpenId('');return}
  setPageSelectorOpenId(id);
  if(staged.pages.length)return;
  setStagedUploads(previous=>previous.map(item=>item.id===id?{...item,pageLoading:true,pageError:undefined}:item));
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
   setStagedUploads(previous=>previous.map(item=>item.id===id?{...item,pages,pageLoading:false}:item));
  }catch(error){
   setStagedUploads(previous=>previous.map(item=>item.id===id?{...item,pageLoading:false,pageError:error instanceof Error?error.message:'آماده‌سازی صفحات PDF ناموفق بود.'}:item));
  }finally{if(pdf)await pdf.destroy()}
 };
 const updateStagedPage=(id:string,patch:Partial<PdfPageSelectorItem>)=>{
  setStagedUploads(previous=>previous.map(item=>item.id===pageSelectorOpenId?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.id===id?{...page,...patch}:page)}:item));
 };
 const moveStagedPage=(index:number,offset:-1|1)=>{
  const item=stagedUploads.find(stage=>stage.id===pageSelectorOpenId);if(!item)return;
  const target=index+offset;if(target<0||target>=item.pages.length)return;
  setStagedUploads(previous=>previous.map(stage=>stage.id===pageSelectorOpenId?{...stage,pageSelection:undefined,pages:(()=>{const next=[...stage.pages];const [page]=next.splice(index,1);next.splice(target,0,page);return next})()}:stage));
 };
 const reorderStagedPage=(sourceIndex:number,targetIndex:number)=>{
  const item=stagedUploads.find(stage=>stage.id===pageSelectorOpenId);if(!item||sourceIndex<0||targetIndex<0||sourceIndex>=item.pages.length||targetIndex>=item.pages.length||sourceIndex===targetIndex)return;
  setStagedUploads(previous=>previous.map(stage=>stage.id===pageSelectorOpenId?{...stage,pageSelection:undefined,pages:(()=>{const next=[...stage.pages];const [page]=next.splice(sourceIndex,1);next.splice(targetIndex,0,page);return next})()}:stage));
 };
 const saveStagedPageSelection=()=>{
  const item=stagedUploads.find(stage=>stage.id===pageSelectorOpenId);if(!item)return;
  const selection=buildPdfPageSelection(item.pages);
  if(!selection.length){setStagedUploads(previous=>previous.map(stage=>stage.id===item.id?{...stage,pageError:'حداقل یک صفحهٔ مرتبط را انتخاب کنید.'}:stage));return}
  if(selection.length>500){setStagedUploads(previous=>previous.map(stage=>stage.id===item.id?{...stage,pageError:'برای هر بخش حداکثر ۵۰۰ صفحه قابل انتخاب است.'}:stage));return}
  setStagedUploads(previous=>previous.map(stage=>stage.id===item.id?{...stage,pageSelection:selection,pageError:undefined}:stage));
  setPageSelectorOpenId('');
 };
 const uploadStagedFiles=async()=>{
  if(!stagedUploads.length||!current)return;
  const wrongShipment=stagedUploads.find(item=>item.shipmentId!==current.id);
  if(wrongShipment){setError('محمولهٔ انتخاب‌شده تغییر کرده است. فایل‌های آماده‌شده را لغو و برای محمولهٔ صحیح دوباره انتخاب کنید.');return}
  const unselected=stagedUploads.find(item=>isPdfUploadFile(item.file)&&!item.pageSelection?.length);
  if(unselected){setError('برای فایل PDF «'+unselected.file.name+'» ابتدا صفحات مربوط به این بخش را انتخاب و ثبت کنید.');setPageSelectorOpenId(unselected.id);return}
  setUploading(true);setError('');setMessage('در حال آرشیو فایل‌های اصلی و ثبت صفحات مرتبط در متادیتا…');
  const failures:string[]=[];const remaining:StagedCustomsDocumentUpload[]=[];let completed=0;
  try{
   const folderResult=await listCloudflareFileManagerFolders();
   const shipmentFolder=folderResult.folders.find(f=>f.shipment_id===current.id&&f.folder_type==='shipment');
   const target=shipmentFolder?folderResult.folders.find(f=>f.parent_id===shipmentFolder.id&&f.folder_type==='other'):null;
   if(!target)throw new Error('پوشهٔ اسناد این محموله در فایل‌منیجر D1 پیدا نشد.');
   for(const staged of stagedUploads){
    try{
     const file=staged.file;
     const mime=(file.type||(/\.pdf$/i.test(file.name)?'application/pdf':/\.(jpe?g)$/i.test(file.name)?'image/jpeg':/\.png$/i.test(file.name)?'image/png':'')).toLowerCase();
     if(!['application/pdf','image/jpeg','image/png'].includes(mime))throw new Error('فقط PDF و تصویر JPG/PNG پشتیبانی می‌شود.');
     if(file.size<=0||file.size>20*1024*1024)throw new Error('حجم فایل باید حداکثر ۲۰ مگابایت باشد.');
     const documentType=inferType(file.name);
     const input={folderId:target.id,shipmentId:current.id,documentType,documentName:file.name,tags,operationSections:[] as string[]};
     const idempotencyKey=await createCloudflareFileManagerUploadIdempotencyKey(file,input);
     const archived=await uploadCloudflareFileManagerFile(file,{...input,idempotencyKey});
     if(staged.pageSelection?.length){
      await saveCloudflareFileManagerPageSelection(archived.fileAssetId,'customs-document-manager',staged.pageSelection);
     }
     completed++;
    }catch(error){
     const reason=error instanceof Error?error.message:'آپلود ناموفق بود';
     failures.push(staged.file.name+': '+reason);
     remaining.push({...staged,pageError:reason});
    }
   }
   setStagedUploads(remaining);
   setPageSelectorOpenId('');
   await loadDocs(current.id);
   setMessage(completed+' فایل اصلی با تمام صفحات در فایل‌منیجر و آرشیو تلگرام حفظ شد؛ '+completed+' مورد پردازش شد.'+(failures.length?' موارد نیازمند تلاش مجدد: '+failures.join('؛ '):''));
  }catch(error){setError(error instanceof Error?error.message:'آپلود فایل ناموفق بود.');}
  finally{setUploading(false)}
 };
 const saveMetadata=async()=>{
  if(!metadataDoc||!shipmentId)return;
  setMetadataBusy(true);setError('');setMessage('');
  try{
   const amountText=numberText(metadataForm.invoice_amount);const amount=amountText?Number(amountText):null;
   if(amount!==null&&!Number.isFinite(amount))throw new Error('مبلغ فاکتور معتبر نیست.');
   await jsonRequest('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/documents/'+encodeURIComponent(metadataDoc.id),{
    method:'PATCH',body:JSON.stringify({documentType:metadataForm.document_type||null,documentNumber:metadataForm.document_number.trim()||null,issueDate:metadataForm.issue_date||null,issueDateShamsi:metadataForm.issue_date_shamsi.trim()||null,invoiceAmount:amount,invoiceCurrency:metadataForm.invoice_currency.trim()||null}),
   });
   setMetadataDoc(null);setMessage('مشخصات سند در Cloudflare D1 ذخیره شد.');await loadDocs(shipmentId);
  }catch(e){setError(e instanceof Error?e.message:'ذخیره مشخصات سند ناموفق بود.')}
  finally{setMetadataBusy(false)}
 };
 const beginMetadata=(d:Doc)=>{
  setMetadataDoc(d);setMetadataForm({document_type:(d.document_type||inferType(fileName(d))).toUpperCase(),document_number:d.document_number||'',issue_date:d.issue_date?String(d.issue_date).slice(0,10):'',issue_date_shamsi:d.issue_date_shamsi||'',invoice_amount:d.invoice_amount==null?'':String(d.invoice_amount),invoice_currency:d.invoice_currency||''});
 };
 const markStatus=async(d:Doc,status:string)=>{
  if(!shipmentId)return;
  setBusy(true);setError('');try{
   await jsonRequest('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/documents/'+encodeURIComponent(d.id),{method:'PATCH',body:JSON.stringify({documentType:d.document_type||inferType(fileName(d)),documentNumber:d.document_number,issueDate:d.issue_date,issueDateShamsi:d.issue_date_shamsi,invoiceAmount:d.invoice_amount,invoiceCurrency:d.invoice_currency,status})});
   await loadDocs(shipmentId);setMessage('وضعیت بررسی سند ذخیره شد.');
  }catch(e){setError(e instanceof Error?e.message:'تغییر وضعیت سند ناموفق بود.')}finally{setBusy(false)}
 };
 const makeFile=async(d:Doc)=>{
  if(!d.file_asset_id)throw new Error('برای این سند هنوز نسخهٔ قابل‌دریافت در آرشیو تلگرام وجود ندارد. ابتدا آرشیو فایل را تکمیل کنید.');
  const blob=await downloadCloudflareFileManagerFile(d.file_asset_id);
  return new File([blob],fileName(d),{type:blob.type||d.mime_type||'application/octet-stream'});
 };
 const preview=async(d:Doc)=>{
  setError('');try{const file=await makeFile(d);const url=URL.createObjectURL(file);setPreviewUrl(url);setSelected(d)}catch(e){setError(e instanceof Error?e.message:'نمایش فایل ناموفق بود.')}
 };
 const download=async(d:Doc)=>{
  setError('');try{const blob=await downloadCloudflareFileManagerFile(d.file_asset_id||'');const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=fileName(d);document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500)}catch(e){setError(e instanceof Error?e.message:'دانلود فایل ناموفق بود.')}
 };
 const closePreview=()=>{setSelected(null);setPreviewUrl('')};
 const extractFields=async(d:Doc)=>{
  if(!shipmentId)return;
  setExtracting(d);setExtracted([]);setExtractProgress('در حال آماده‌سازی فایل آرشیوشده برای استخراج محلی…');setError('');
  const endpoint='/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions';
  try{
   await jsonRequest(endpoint,{method:'POST',body:JSON.stringify({documentId:d.id,status:'processing'})});
   const file=await makeFile(d);
   let extractionFile=file;
   if(isPdf(d)&&d.pageSelection?.length){
    const selectedBytes=await createSelectedPdfBytes(file,d.pageSelection);
    const selectedBuffer=new ArrayBuffer(selectedBytes.byteLength);
    new Uint8Array(selectedBuffer).set(selectedBytes);
    extractionFile=new File([selectedBuffer],file.name.replace(/\.pdf$/i,'')+'-selected-pages.pdf',{type:'application/pdf'});
   }
   const text=await extractDocumentText(extractionFile,setExtractProgress,d.pageSelection?.length||40);
   const originalPage=(extractedPage:number)=>d.pageSelection?.[extractedPage-1]?.pageNumber||extractedPage;
   const parsed=parsePreDeclarationDocumentText(text);
   const rows=toPreDeclarationExtractionRows(parsed).map(row=>({...row,page:originalPage(row.page||1),label:fieldLabels[row.key]||row.key,sourceText:''}));
   const identities=extractProformaInvoiceIdentity(text,d.pageSelection?.[0]?.pageNumber||1,'local-pdf-ocr',0.68);
   for(const item of identities){if(!rows.some(row=>row.key===item.key))rows.push({key:item.key,value:item.value,label:item.label,page:item.page,confidence:item.confidence,method:'local-pdf-ocr',sourceText:item.sourceText})}
   await jsonRequest(endpoint,{method:'POST',body:JSON.stringify({documentId:d.id,status:'completed',fields:rows,result:parsed})});
   setExtracted(rows.map(row=>({key:row.key,label:row.label,value:row.value,page:row.page||1,source:'OCR/متن PDF محلی',confidence:row.confidence||0.55})));
   setExtractProgress(rows.length?'استخراج انجام شد و فیلدها در D1 ذخیره شدند.':'متن سند خوانده شد، اما فیلد شناخته‌شده‌ای مطابق الگوهای فعلی پیدا نشد.');
   await loadDocs(shipmentId);
  }catch(e){
   const textError=e instanceof Error?e.message:'استخراج اطلاعات سند ناموفق بود.';
   await jsonRequest(endpoint,{method:'POST',body:JSON.stringify({documentId:d.id,status:'failed',error:textError.slice(0,1000)})}).catch(()=>undefined);
   setExtractProgress('');setError(textError);
  }
 };
 const closeExtraction=()=>{setExtracting(null);setExtractProgress('');setExtracted([])};

 return <main dir="rtl" className="customs-document-manager-page min-h-screen p-4 md:p-6" style={{background:'var(--bg)',color:'var(--text)'}}>
  <div className="max-w-7xl mx-auto space-y-4">
   <header className="flex flex-wrap items-center justify-between gap-3">
    <div><h1 className="text-2xl font-black">اسناد محموله</h1><p className="text-xs app-muted mt-1">فهرست و آرشیو فایل‌ها از Cloudflare D1 و تلگرام خوانده می‌شود؛ استخراج متن و OCR روی همین دستگاه انجام می‌شود.</p>{current&&<p className="text-xs mt-2 font-bold">گمرک محل اظهار: {current.customs_office_label} · رویه گمرکی: {current.customs_regime_label}</p>}</div>
    <div className="flex gap-2"><button onClick={()=>current&&docs[0]&&void extractFields(docs[0])} disabled={!current||!docs.length||busy||!docs[0]?.file_asset_id} className="rounded-xl px-4 py-3 bg-[var(--primary)] text-white font-bold disabled:opacity-50"><FileSearch size={16} className="inline ml-2"/>استخراج اطلاعات</button><button className="icon-btn" onClick={()=>void refresh()} title="بروزرسانی"><RefreshCw size={17}/></button></div>
   </header>
   <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs flex items-center gap-2"><ShieldCheck size={16}/>اتصال فعال: Cloudflare D1 · آرشیو تلگرام · بدون خواندن فایل از Supabase</div>
   {error&&<div className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-700 whitespace-pre-wrap">{error}<button className="float-left" onClick={()=>setError('')}><X size={15}/></button></div>}
   {message&&<div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-sm text-emerald-700">{message}</div>}
   <section className="rounded-2xl border app-border bg-[var(--surface)] p-4">
    <div className="flex flex-col md:flex-row gap-3 items-end">
     <label className="block flex-1 w-full"><span className="text-xs app-muted">محموله</span><select value={shipmentId} onChange={e=>setShipmentId(e.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب محموله</option>{shipments.map(s=><option key={s.id} value={s.id}>{s.display_name} — B/L: {s.bill_of_lading_no||'—'} — گمرک: {s.customs_office_label}</option>)}</select></label>
     <button disabled={!current||busy||uploading} onClick={()=>inputRef.current?.click()} className="rounded-xl px-4 py-3 bg-[var(--primary)] text-white font-bold disabled:opacity-50"><Upload size={16} className="inline ml-2"/>آپلود فایل</button>
     <input ref={inputRef} hidden type="file" multiple accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" onChange={e=>{const files=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';if(files.length)void upload(files)}}/>
    </div>
    <label className="mt-3 block"><span className="mb-1 block text-xs font-bold app-muted">برچسب‌های اسناد (اختیاری)</span><input value={tagInput} onChange={e=>setTagInput(e.target.value)} disabled={uploading} placeholder="بارنامه، فاکتور، قبض انبار، گواهی مبدأ" className="w-full rounded-xl border app-border bg-[var(--surface)] px-3 py-2 text-sm"/></label>
    {current&&<div className="mt-4 grid grid-cols-2 md:grid-cols-5 gap-2 text-sm"><div className="rounded-xl bg-[var(--surface-2)] p-3"><span className="app-muted text-xs block">نام محموله</span><b>{current.display_name}</b></div><div className="rounded-xl bg-[var(--surface-2)] p-3"><span className="app-muted text-xs block">صاحب کالا</span><b>{current.cargo_owner||'—'}</b></div><div className="rounded-xl bg-[var(--surface-2)] p-3"><span className="app-muted text-xs block">تعداد</span><b>{current.quantity??'—'} {current.quantity_unit}</b></div><div className="rounded-xl bg-[var(--surface-2)] p-3"><span className="app-muted text-xs block">کشتی</span><b>{current.vessel_name||'—'}</b></div><div className="rounded-xl bg-[var(--surface-2)] p-3"><span className="app-muted text-xs block">مدارک پایه ناقص</span><b className={missing.length?'text-amber-600':'text-emerald-600'}>{missing.length?missing.length+' مورد':'کامل'}</b></div></div>}
   </section>
   {PDF_PAGE_SELECTOR_UPLOADS_ENABLED&&isCloudflareD1AuthHost()&&stagedUploads.length>0&&<section className="rounded-2xl border border-blue-500/30 bg-[var(--surface)] p-4 space-y-3">
    <div className="flex flex-wrap items-center gap-2"><div className="flex-1"><b className="text-sm">فایل‌های آمادهٔ آرشیو</b><p className="mt-1 text-xs app-muted">برای هر PDF، صفحات مرتبط با بخش اسناد محموله را انتخاب کنید. فایل اصلی با همهٔ صفحات، بدون تغییر، آرشیو می‌شود.</p></div><span className="rounded-lg bg-blue-500/10 px-3 py-1 text-xs font-bold">{stagedUploads.length} فایل</span></div>
    <div className="space-y-3">{stagedUploads.map(stage=><article key={stage.id} className="rounded-xl border app-border bg-[var(--surface-2)] p-3 space-y-2">
     <div className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-1 break-all text-sm">{stage.file.name}</b><span className="text-[11px] app-muted">{sizeText(stage.file.size)}</span>
      {isPdfUploadFile(stage.file)&&<button type="button" disabled={uploading||stage.pageLoading} onClick={()=>void openStagedPageSelector(stage.id)} className="rounded-lg border border-blue-500/40 px-3 py-2 text-xs font-bold text-blue-600 disabled:opacity-40">{pageSelectorOpenId===stage.id?'بستن انتخاب صفحات':stage.pageSelection?.length?'تغییر صفحات ('+stage.pageSelection.length+')':'انتخاب صفحات مربوط'}</button>}
      <button type="button" disabled={uploading} onClick={()=>{setStagedUploads(previous=>previous.filter(item=>item.id!==stage.id));if(pageSelectorOpenId===stage.id)setPageSelectorOpenId('')}} className="rounded-lg border app-border p-2 text-xs disabled:opacity-40">حذف از فهرست</button>
     </div>
     {stage.pageSelection?.length>0&&<div className="text-[11px] text-emerald-700 dark:text-emerald-300">صفحات ثبت‌شده برای این بخش: {stage.pageSelection.map(page=>page.pageNumber).join('، ')}</div>}
     {stage.pageError&&<div role="alert" className="rounded-lg bg-rose-500/10 p-2 text-xs text-rose-600">{stage.pageError}</div>}
     {pageSelectorOpenId===stage.id&&<div className="space-y-2 rounded-xl border border-blue-500/30 p-3">
      {stage.pageLoading&&<div className="flex items-center gap-2 text-xs text-blue-600"><Loader2 size={15} className="animate-spin"/>در حال ساخت پیش‌نمایش صفحات PDF…</div>}
      {!stage.pageLoading&&stage.pages.length>0&&<PdfPageSelector
       pages={stage.pages}
       documents={[{id:stage.id,file:stage.file}]}
       onToggleSelection={id=>setStagedUploads(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.id===id?{...page,selected:!page.selected}:page)}:item))}
       onChangeLabel={(id,label)=>updateStagedPage(id,{label})}
       onMovePage={moveStagedPage}
       onReorderPage={reorderStagedPage}
       onRequestAddFiles={()=>inputRef.current?.click()}
      />}
      <div className="flex flex-wrap items-center gap-2">
       <button type="button" disabled={stage.pageLoading||!stage.pages.length} onClick={()=>setStagedUploads(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>({...page,selected:true}))}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">انتخاب همه</button>
       <button type="button" disabled={stage.pageLoading||!stage.pages.length} onClick={()=>setStagedUploads(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>({...page,selected:false}))}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">پاک‌کردن انتخاب</button>
       <button type="button" disabled={stage.pageLoading||!stage.pages.some(page=>page.selected)} onClick={()=>setStagedUploads(previous=>previous.map(item=>item.id===stage.id?{...item,pageSelection:undefined,pages:item.pages.map(page=>page.selected?{...page,rotation:(page.rotation+90)%360}:page)}:item))} className="rounded-lg border app-border px-3 py-2 text-xs disabled:opacity-40">چرخش ۹۰ درجهٔ انتخاب‌شده‌ها</button>
       <span className="text-xs app-muted">انتخاب فعلی: {stage.pages.filter(page=>page.selected).length} صفحه</span>
       <button type="button" disabled={stage.pageLoading||!stage.pages.some(page=>page.selected)} onClick={saveStagedPageSelection} className="mr-auto rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-bold text-white disabled:opacity-40">ثبت صفحات مربوط</button>
      </div>
     </div>}
    </article>)}</div>
    <div className="flex flex-wrap justify-end gap-2"><button type="button" disabled={uploading} onClick={()=>{setStagedUploads([]);setPageSelectorOpenId('')}} className="rounded-lg border app-border px-4 py-2 text-xs disabled:opacity-40">لغو همه</button><button type="button" disabled={uploading||stagedUploads.some(stage=>isPdfUploadFile(stage.file)&&!stage.pageSelection?.length)} onClick={()=>void uploadStagedFiles()} className="rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40">{uploading?<><Loader2 size={15} className="inline ml-2 animate-spin"/>در حال آرشیو…</>:'آرشیو فایل‌های اصلی و ثبت صفحات'}</button></div>
   </section>}
   {current&&<section className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4"><div className="font-black text-sm">وضعیت مدارک پایه</div><div className="text-xs mt-1">{missing.length?missing.map(label).join('، '):'همه مدارک پایه ثبت شده‌اند'}.</div><div className="text-[11px] app-muted mt-1">این هشدار است و آپلود سند را اجباری نمی‌کند.</div></section>}
   <section className="flex flex-col md:flex-row gap-2"><div className="relative flex-1"><Search size={17} className="absolute right-3 top-3.5 app-muted"/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="جستجوی نام فایل یا نوع سند…" className="w-full rounded-xl border app-border bg-[var(--surface)] p-3 pr-10"/></div><select value={type} onChange={e=>setType(e.target.value)} className="rounded-xl border app-border bg-[var(--surface)] p-3"><option value="">همه اسناد</option>{TYPES.map(t=><option key={t.v} value={t.v}>{t.l}</option>)}</select></section>
   {busy&&<div className="flex justify-center py-4"><Loader2 className="animate-spin"/></div>}
   {!busy&&!shipmentId&&<div className="rounded-2xl border app-border bg-[var(--surface)] p-10 text-center app-muted">ابتدا یک محموله را انتخاب کنید.</div>}
   {!busy&&shipmentId&&!filtered.length&&<div className="rounded-2xl border app-border bg-[var(--surface)] p-10 text-center app-muted">برای این محموله در Cloudflare D1 سندی پیدا نشد. فهرست محموله‌ها را تازه‌سازی کنید یا شناسه محموله را بررسی کنید.</div>}
   {filtered.length>0&&<section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">{filtered.map(d=><article key={d.id} className="rounded-2xl border app-border bg-[var(--surface)] p-3">
    <button onClick={()=>void preview(d)} className="w-full text-right" disabled={!d.file_asset_id}><div className="h-28 rounded-xl bg-[var(--surface-2)] flex items-center justify-center">{isImage(d)?<ImageIcon size={46}/>:<FileText size={46}/>}</div><div className="mt-3 font-bold text-sm break-all">{fileName(d)}</div><div className="text-xs app-muted mt-1">{label(d.document_type||inferType(fileName(d)))} · {sizeText(d.size_bytes)||'—'}</div><div className="text-[11px] mt-1">{hasArchive(d)?<span className="text-emerald-600">آرشیو تلگرام آماده است</span>:<span className="text-amber-600">در انتظار تکمیل آرشیو</span>}</div></button>
    {(d.document_number||d.issue_date||d.issue_date_shamsi||d.invoice_amount!=null)&&<div className="mt-2 rounded-lg bg-[var(--surface-2)] p-2 text-[11px] app-muted">{d.document_number&&<div>شماره: <b dir="ltr">{d.document_number}</b></div>}{(d.issue_date_shamsi||d.issue_date)&&<div>تاریخ: <b dir="ltr">{d.issue_date_shamsi||d.issue_date}</b></div>}{d.invoice_amount!=null&&<div>مبلغ: <b dir="ltr">{d.invoice_amount} {d.invoice_currency||''}</b></div>}</div>}
    {d.pageSelection?.length>0&&<div className="mt-2 rounded-lg bg-blue-500/5 p-2 text-[11px] text-blue-700 dark:text-blue-300">صفحات مرتبط با بخش اسناد محموله: {d.pageSelection.map(page=>page.pageNumber).join('، ')}</div>}
    <button type="button" className="mt-2 w-full rounded-lg border app-border px-2 py-1.5 text-xs" onClick={()=>beginMetadata(d)}>ویرایش مشخصات سند</button>
    <div className="mt-2"><AddReminderButton entityType={d.source} entityId={d.id} defaultTitle={'پیگیری سند '+fileName(d)}/></div>
    <div className="flex gap-1 mt-2"><button className="icon-btn flex-1" onClick={()=>void preview(d)} title="نمایش" disabled={!d.file_asset_id}><Eye size={15}/></button><button className="icon-btn flex-1" onClick={()=>void extractFields(d)} title="استخراج اطلاعات" disabled={!d.file_asset_id||Boolean(extracting)}><FileSearch size={15}/></button><button className="icon-btn flex-1" onClick={()=>void download(d)} title="دانلود" disabled={!d.file_asset_id}><Download size={15}/></button></div>
    {d.source==='customs_documents'&&<div className="flex gap-1 mt-2"><button onClick={()=>void markStatus(d,'approved')} disabled={busy} className="flex-1 rounded-lg border border-emerald-500/40 px-2 py-1.5 text-[11px] text-emerald-600"><Check size={13} className="inline ml-1"/>تأیید</button><button onClick={()=>void markStatus(d,'rejected')} disabled={busy} className="flex-1 rounded-lg border border-red-500/40 px-2 py-1.5 text-[11px] text-red-600">رد</button></div>}
   </article>)}</section>}
   {extracting&&<section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex items-center gap-2"><FileSearch size={18}/><b className="flex-1">استخراج اطلاعات: {fileName(extracting)}</b><button className="icon-btn" onClick={closeExtraction}><X size={17}/></button></div>{extractProgress&&<div className="text-xs app-muted mt-3">{extractProgress}</div>}{extracted.length>0&&<div className="grid md:grid-cols-2 gap-2 mt-3">{extracted.map(x=><div key={x.key} className="rounded-xl border app-border bg-[var(--surface-2)] p-3"><div className="font-bold">{x.label}</div><div className="text-lg font-black mt-1" dir="ltr">{x.value}</div><div className="text-[11px] app-muted mt-1">صفحه {x.page} · {x.source} · اطمینان {Math.round(x.confidence*100)}٪</div></div>)}</div>}</section>}
   {metadataDoc&&<div className="fixed inset-0 z-50 bg-black/60 p-4 grid place-items-center"><div className="w-full max-w-2xl rounded-2xl bg-[var(--surface)] border app-border p-4 space-y-3"><div className="flex items-center"><b className="flex-1">مشخصات سند: {fileName(metadataDoc)}</b><button className="icon-btn" onClick={()=>setMetadataDoc(null)}><X size={16}/></button></div><div className="grid md:grid-cols-2 gap-3"><label className="text-xs app-muted">نوع سند<select value={metadataForm.document_type} onChange={e=>setMetadataForm(p=>({...p,document_type:e.target.value}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2">{TYPES.map(t=><option key={t.v} value={t.v}>{t.l}</option>)}</select></label><label className="text-xs app-muted">شماره سند<input value={metadataForm.document_number} onChange={e=>setMetadataForm(p=>({...p,document_number:e.target.value}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2"/></label><label className="text-xs app-muted">تاریخ میلادی<input type="date" value={metadataForm.issue_date} onChange={e=>setMetadataForm(p=>({...p,issue_date:e.target.value}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2"/></label><label className="text-xs app-muted">تاریخ شمسی<input value={metadataForm.issue_date_shamsi} onChange={e=>setMetadataForm(p=>({...p,issue_date_shamsi:e.target.value}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2"/></label><label className="text-xs app-muted">مبلغ فاکتور<input value={metadataForm.invoice_amount} onChange={e=>setMetadataForm(p=>({...p,invoice_amount:e.target.value}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2"/></label><label className="text-xs app-muted">ارز<input value={metadataForm.invoice_currency} onChange={e=>setMetadataForm(p=>({...p,invoice_currency:e.target.value.toUpperCase()}))} className="mt-1 w-full rounded-lg border app-border bg-[var(--surface-2)] p-2"/></label></div><div className="flex justify-end gap-2"><button onClick={()=>setMetadataDoc(null)} className="rounded-lg border app-border px-4 py-2">انصراف</button><button onClick={()=>void saveMetadata()} disabled={metadataBusy} className="rounded-lg bg-[var(--primary)] text-white px-4 py-2">{metadataBusy?'در حال ذخیره…':'ذخیره مشخصات'}</button></div></div></div>}
   {selected&&previewUrl&&isImage(selected)&&<div className="fixed inset-0 z-50 bg-black/70 p-4" onClick={closePreview}><div className="h-full bg-[var(--surface)] rounded-2xl flex flex-col overflow-hidden" onClick={e=>e.stopPropagation()}><div className="p-3 flex items-center gap-2 border-b app-border"><b className="flex-1 break-all">{fileName(selected)}</b><button className="icon-btn" onClick={()=>void download(selected)}><Download size={16}/></button><button className="icon-btn" onClick={closePreview}><X size={18}/></button></div><div className="flex-1 overflow-auto flex items-center justify-center p-4"><img src={previewUrl} alt={fileName(selected)} className="max-w-full max-h-full object-contain"/></div></div></div>}
   {selected&&previewUrl&&isPdf(selected)&&<PdfDocumentViewer url={previewUrl} name={fileName(selected)} onClose={closePreview} onDownload={()=>void download(selected)}/>}
  </div>
 </main>
};
export default CustomsDocumentManagerPage;
