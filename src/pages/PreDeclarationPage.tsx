import React,{useEffect,useMemo,useRef,useState}from'react';
import{Calculator,Check,Copy,FileSearch,Loader2,Printer,RotateCcw,Save,Sparkles,ClipboardPaste,ChevronLeft,ChevronRight,ZoomIn,ZoomOut,X,FileText}from'lucide-react';
import{Link,useSearchParams}from'react-router-dom';
import {parsePreDeclarationDocumentText,toPreDeclarationExtractionRows} from '../lib/preDeclarationLocalExtraction';
import { CustomsShipmentDocumentReview } from '../components/CustomsShipmentDocumentReview';
import { CustomsPreDeclarationCompare } from '../components/CustomsPreDeclarationCompare';
import{useAuth}from'../context/AuthContext';
import{useAutosavedDraft,formDraftKey}from'../hooks/useAutosavedDraft';
import{FormDraftIndicator}from'../components/FormDraftIndicator';
import {ShipmentStageCosts} from '../features/finance/ShipmentStageCosts';
import {JalaliDateField} from '../components/JalaliDateField';
import { registrationOrderDateToJalali as gregorianOrderDateToJalali, resolveRegistrationOrderDate } from '../lib/preDeclarationRegistrationDate';
import { normalizePreDeclarationDate } from '../lib/preDeclarationDate';
import { buildPdfPageEvidenceIndex, buildPdfPageEvidenceIndexFromPositionedText, findPdfFieldEvidence, mapPdfFieldEvidence, extractMappedPdfFieldEvidence, isPdfFieldValueSupportedBySource, type PdfEvidenceTextItem, type PdfPageEvidenceIndex, type PdfFieldEvidenceMatch, type PositionedPdfText } from '../lib/preDeclarationPdfEvidence';
import { createPdfOcrWorker, type PdfOcrWorker } from '../lib/pdfOcrWorker';
import { buildDocumentPageFeatures, buildDocumentPageFeaturesFromText, matchRecognitionSamplePage, type RecognitionSample } from '../lib/pdfRecognition';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
// Use the same-origin worker copied by the production build. Bundler-generated
// worker URLs have caused fake-worker/CORS failures on installed Safari PWAs.
pdfjsLib.GlobalWorkerOptions.workerSrc='/pdfjs/pdf.worker.compat.js';
type V=Record<string,string>;
type Shipment={id:string;client_id:string|null;shipping_line:string|null;bill_of_lading_no:string|null;cargo_count:number|null;cargo_count_unit:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;current_status:string;display_name:string|null;customs_office_id?:string|null;case_customs_regime?:string|null;case_id?:string|null;registration_order_id?:string|null;organization_id?:string};type RegistrationOrderShared={id:string|null;order_number:string;order_date:string|null;currency:string|null;bank_name:string|null;bank_branch:string|null;bank_branch_code:string|null;payment_instrument_code:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;value_amount:number|null;client_id?:string|null;is_closed?:boolean;tariff_code?:string|null;legacy_source_count?:number;legacy_conflicts?:string[]};
type CustomsOffice={id:string;organization_id:string|null;code:string;name:string;city:string;is_active:boolean};
const customsRegimes=[['import_definitive','واردات قطعی'],['export_definitive','صادرات قطعی'],['temporary_export','صادرات موقت'],['import_temporary','ورود موقت'],['temporary_processing','ورود موقت برای پردازش'],['re_export','مرجوعی / اعاده به خارج'],['external_transit','ترانزیت خارجی'],['internal_transit','ترانزیت داخلی'],['re_import','ورود مجدد'],['cabotage','کابوتاژ'],['customs_warehouse','ورود به انبار گمرکی'],['free_zone','رویه منطقه آزاد'],['other','سایر رویه‌ها']] as const;
type Doc={id:string;document_name:string;original_file_name:string;storage_path:string;mime_type:string;size_bytes?:number;storage_backend?:string;file_asset_id?:string|null;folder_id?:string|null;document_type?:string|null;source:'shipment_documents'|'customs_documents'};
type DeclarationFieldEvidence={id:string;organization_id:string;shipment_id:string;document_id:string|null;document_source:'shipment_documents'|'customs_documents';field_key:string;extracted_value:string;quoted_text:string;page_number:number|null;bounding_box_json:string|null;source_method:'pdf_text'|'ocr_word_box'|'manual';provider:string|null;verification_status:'pending'|'confirmed'|'edited'|'no_source';confirmed_value:string|null;confirmed_by:string|null;confirmed_at:string|null;created_at:string;updated_at:string};
type EvidenceSourcePreview={image:string;quote:string;documentName:string;pageNumber:number;fieldLabel:string;top:number;left:number};
type StepDocumentPreview={documentId:string;image:string;documentName:string;pageNumber:number;pageCount:number};
const fields:[string,string][]=[['vesselType','نوع کشتی'],['regNumber','شماره ثبت سفارش'],['regDate','تاریخ ثبت سفارش'],['packageCount','تعداد'],['warehouseReceiptNo','شماره قبض انبار'],['warehouseReceiptDate','تاریخ قبض انبار'],['cargoDescription','شرح کالا'],['originCountry','کشور مبدا'],['transactionCountry','کشور طرف معامله'],['deliveryTerm','شرایط تحویل'],['invoiceAmount','مبلغ کل فاکتور'],['invoiceCurrency','ارز'],['bankBranchCode','کد شعبه بانک'],['bankName','نام بانک'],['bankBranch','شعبه بانک'],['lcNumber','شماره اعتبار اسنادی'],['dutyRate','ماخذ حقوق ورودی'],['tariffCode','کد تعرفه کالا'],['netWeight','وزن خالص'],['grossWeight','وزن ناخالص'],['billOfLading','شماره بارنامه'],['sataCode','کد ساتا این محموله'],['insuranceIrr','بیمه (ریال)']];
const blank:V=Object.fromEntries(fields.map(([k])=>[k,'']));
const workflowSteps=[
 {id:'customs',label:'گمرک و رویه',description:'ابتدا گمرک و رویه موردنظر را مشخص کن؛ برای رفتن به بخش بعدی نیازی به تکمیل این موارد نیست.',fieldKeys:[] as string[]},
 {id:'registration',label:'ثبت سفارش',description:'ثبت سفارش مادر را متصل کن و اطلاعات و سند ثبت سفارش را کنار هم بررسی کن.',fieldKeys:['regNumber','regDate','bankBranchCode','bankName','bankBranch','lcNumber']},
 {id:'warehouse',label:'قبض انبار و کالا',description:'اطلاعات قبض انبار و مشخصات محموله را با تصویر سند تطبیق بده.',fieldKeys:['vesselType','packageCount','warehouseReceiptNo','warehouseReceiptDate','cargoDescription','originCountry','transactionCountry','deliveryTerm']},
 {id:'invoice',label:'فاکتور و ارزش',description:'ارزش، ارز و بیمه را در کنار فاکتور و اسناد مالی بررسی کن.',fieldKeys:['invoiceAmount','invoiceCurrency','insuranceIrr']},
 {id:'other',label:'حمل، تعرفه و سایر',description:'اطلاعات حمل، تعرفه، وزن و موارد تکمیلی را وارد یا بررسی کن.',fieldKeys:['dutyRate','tariffCode','netWeight','grossWeight','billOfLading','sataCode']}
] as const;
const stepDocumentTerms:Record<string,string[]>={registration:['registration_order','registration','order','ثبت سفارش','سفارش'],warehouse:['warehouse_receipt','warehouse','receipt','قبض انبار','قبض'],invoice:['invoice','proforma','factor','فاکتور','پیش فاکتور','سیاهه'],other:['bill_of_lading','packing','permit','license','بارنامه','مجوز','packing list']};
const documentMatchesStep=(doc:Doc,stepId:string)=>{
 const haystack=(String(doc.document_type||'')+' '+doc.document_name+' '+doc.original_file_name).toLocaleLowerCase('fa').replace(/[-_]+/g,' ');
 return (stepDocumentTerms[stepId]||[]).some(term=>haystack.includes(term.toLocaleLowerCase('fa')));
};

const usable=(value:unknown)=>{const text=String(value??'').trim();return !!text&&!/^x{2,}$/i.test(text)&&text!=='—'&&text!=='-'};
const digits=(s:string)=>s.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const faDigits=(value:string|number)=>String(value).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const normalizeVesselType=(value:any)=>{const s=String(value??'').trim().toLowerCase();if(!s)return'';if(/خارج|foreign|international/.test(s))return'خارجی';if(/ایران|iran|داخلی|national/.test(s))return'ایرانی';return s==='ایرانی'||s==='خارجی'?s:''};
const weightKg=(x:any)=>{const s=digits(String(x??'')).replace(/,/g,'').replace(/٬/g,'').trim();const m=s.match(/(-?\d+(?:\.\d+)?)\s*(MT|M\/T|TONNES?|TON|T|تن|کیلوگرم|کیلو|KG|KGS|G|GRAMS?|گرم)?/i);if(!m)return '';const n=Number(m[1]);if(!Number.isFinite(n))return '';const u=String(m[2]||'').toUpperCase();return String(Math.round(/^(MT|M\/T|TONNES?|TON|T|تن)$/.test(u)?n*1000:/^(G|GRAMS?|گرم)$/.test(u)?n/1000:n))};

const calculateExpression=(expression:string):number|null=>{try{const source=digits(expression).replace(/[٬,\s]/g,'').replace(/×/g,'*').replace(/÷/g,'/').replace(/[−–]/g,'-').replace(/٫/g,'.');if(!source)return null;let i=0;const parseExpression=():number=>{let n=parseTerm();while(source[i]==='+'||source[i]==='-'){const op=source[i++];const rhs=parseTerm();n=op==='+'?n+rhs:n-rhs}return n};const parseTerm=():number=>{let n=parseUnary();while(source[i]==='*'||source[i]==='/'){const op=source[i++];const rhs=parseUnary();if(op==='/'&&rhs===0)throw new Error('تقسیم بر صفر');n=op==='*'?n*rhs:n/rhs}return n};const parseUnary=():number=>{if(source[i]==='+'){i++;return parseUnary()}if(source[i]==='-'){i++;return-parseUnary()}return parsePrimary()};const parsePrimary=():number=>{let n:number;if(source[i]==='('){i++;n=parseExpression();if(source[i]!==')')throw new Error('پرانتز ناقص است');i++}else{const start=i;while(/[0-9.]/.test(source[i]||''))i++;if(start===i)throw new Error('عدد نامعتبر است');const token=source.slice(start,i);if((token.match(/\./g)||[]).length>1)throw new Error('عدد نامعتبر است');n=Number(token);if(!Number.isFinite(n))throw new Error('عدد نامعتبر است')}if(source[i]==='%'){n/=100;i++}return n};const result=parseExpression();if(i!==source.length||!Number.isFinite(result))return null;return result}catch{return null}};
const formatPersianNumber=(value:number)=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:6}).format(value);

const InsuranceCalculator:React.FC<{initialValue:string;onApply:(value:string)=>void;onClose:()=>void}> = ({initialValue,onApply,onClose})=>{
 const[expression,setExpression]=useState(digits(initialValue));
 const result=useMemo(()=>calculateExpression(expression),[expression]);
 const press=(key:string)=>{if(key==='C'){setExpression('');return}if(key==='⌫'){setExpression(v=>v.slice(0,-1));return}if(key==='='){if(result!==null)setExpression(String(Number(result.toPrecision(12))));return}const value=key==='٫'?'.':key==='×'?'*':key==='÷'?'/':key==='−'?'-':key;setExpression(v=>v+value)};
 const keys=['۷','۸','۹','÷','۴','۵','۶','×','۱','۲','۳','−','۰','٫','%','+','(',')','⌫','C','='];
 return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={onClose}>
  <section dir="rtl" role="dialog" aria-modal="true" aria-label="ماشین‌حساب مبلغ بیمه" onClick={e=>e.stopPropagation()} className="w-full max-w-sm rounded-2xl border app-border bg-[var(--surface)] p-4 shadow-2xl">
   <header className="mb-3 flex items-center justify-between gap-3"><div className="flex items-center gap-2 font-black"><Calculator size={20}/>ماشین‌حساب مبلغ بیمه</div><button type="button" onClick={onClose} className="rounded-lg border app-border px-3 py-1" aria-label="بستن">×</button></header>
   <label className="block text-xs app-muted">عبارت محاسباتی</label>
   <input autoFocus value={faDigits(expression).replace(/\*/g,'×').replace(/\//g,'÷').replace(/-/g,'−').replace(/\./g,'٫')} onChange={e=>setExpression(digits(e.target.value).replace(/[×xX]/g,'*').replace(/÷/g,'/').replace(/[−–]/g,'-').replace(/٫/g,'.'))} dir="ltr" inputMode="decimal" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-left text-lg font-bold"/>
   <div className="mt-3 rounded-xl bg-[var(--surface-2)] p-3"><div className="text-xs app-muted">نتیجه (ریال)</div><div className="mt-1 min-h-7 text-xl font-black">{result===null?'—':formatPersianNumber(result)}</div></div>
   <div className="mt-3 grid grid-cols-4 gap-2">{keys.map(key=><button type="button" key={key} onClick={()=>press(key)} className={'min-h-11 rounded-xl border app-border font-bold '+(key==='='?'bg-[var(--primary)] text-white':key==='C'?'text-red-500':'bg-[var(--surface-2)]')} aria-label={key==='⌫'?'حذف رقم آخر':key==='C'?'پاک کردن':key}>{key}</button>)}</div>
   <div className="mt-3 flex gap-2"><button type="button" onClick={onClose} className="flex-1 rounded-xl border app-border px-3 py-3 font-bold">انصراف</button><button type="button" disabled={result===null} onClick={()=>{if(result!==null){onApply(String(Math.round(result)));onClose()}}} className="flex-1 rounded-xl bg-[var(--primary)] px-3 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">انتقال به مبلغ بیمه</button></div>
  </section>
 </div>
};

const line=(text:string,label:string)=>{for(const raw of text.replace(/\r/g,'').split('\n')){const x=raw.trim();if(x.toLowerCase().startsWith(label.toLowerCase()+':')||x.startsWith(label+'：'))return x.slice(x.indexOf(':')>=0?x.indexOf(':')+1:x.indexOf('：')+1).trim()}return ''};
const parseSmartPaste=(text:string):V=>{const out:{[k:string]:string}={...blank};const first=text.replace(/\r/g,'').split('\n').find(x=>x.trim())||'';const m=first.match(/^(\d+)\s*(?:رول|roll|عدد|کیسه|تن)?/i);if(m)out.packageCount=digits(m[1]);const map:[keyof V,string][]=[['vesselType','نوع کشتی'],['regNumber','شماره ثبت سفارش'],['regDate','تاریخ ثبت سفارش'],['warehouseReceiptNo','شماره قبض انبار'],['warehouseReceiptDate','تاریخ قبض انبار'],['cargoDescription','شرح کالا'],['originCountry','کشور مبدا'],['transactionCountry','کشور طرف معامله'],['deliveryTerm','شرایط تحویل'],['invoiceAmount','مبلغ کل فاکتور'],['invoiceCurrency','ارز'],['dutyRate','ماخذ حقوق ورودی'],['tariffCode','کد تعرفه کالا'],['netWeight','وزن خالص'],['grossWeight','وزن ناخالص'],['billOfLading','شماره بارنامه'],['sataCode','کد ساتا این محموله'],['insuranceIrr','بیمه (ریال)']];map.forEach(([k,l])=>{const v=line(text,l);if(v)out[k]=v});out.vesselType=normalizeVesselType(out.vesselType);out.netWeight=weightKg(out.netWeight);out.grossWeight=weightKg(out.grossWeight);return out};
export const PreDeclarationPage:React.FC=()=>{
const{user,profile}=useAuth();const[params]=useSearchParams();const shipmentId=params.get('shipmentId')||'';const[shipment,setShipment]=useState<Shipment|null>(null);const[registrationOrder,setRegistrationOrder]=useState<RegistrationOrderShared|null>(null);const[registrationOrders,setRegistrationOrders]=useState<RegistrationOrderShared[]>([]);const[linkingRegistrationOrder,setLinkingRegistrationOrder]=useState(false);const[recognitionSamples,setRecognitionSamples]=useState<RecognitionSample[]>([]);const[recognitionSamplesStatus,setRecognitionSamplesStatus]=useState('');const[clientName,setClientName]=useState('');const[offices,setOffices]=useState<CustomsOffice[]>([]);const[customsOfficeId,setCustomsOfficeId]=useState('');const[customsRegime,setCustomsRegime]=useState('');const[docs,setDocs]=useState<Doc[]>([]);const[values,setValues]=useState<V>(blank);const[extracted,setExtracted]=useState<V>(blank);const registrationOrderDateRef=useRef('');const[needed,setNeeded]=useState('');const[paste,setPaste]=useState('');const[busy,setBusy]=useState(false);const[status,setStatus]=useState('');const[copied,setCopied]=useState(false);const[registered,setRegistered]=useState(false);const[insuranceCalcOpen,setInsuranceCalcOpen]=useState(false);const aiProvider='cloudflare' as const;const[dateWarnings,setDateWarnings]=useState<Record<string,string>>({});const[fieldEvidence,setFieldEvidence]=useState<DeclarationFieldEvidence[]>([]);const[fieldConflicts,setFieldConflicts]=useState<Record<string,string[]>>({});const[evidenceReviewBusy,setEvidenceReviewBusy]=useState('');const[editingEvidenceId,setEditingEvidenceId]=useState('');const[editingEvidenceValue,setEditingEvidenceValue]=useState('');const[evidenceSourcePreview,setEvidenceSourcePreview]=useState<EvidenceSourcePreview|null>(null);const[activeWorkflowStep,setActiveWorkflowStep]=useState('customs');const[stepDocumentSelections,setStepDocumentSelections]=useState<Record<string,string>>({});const[stepDocumentPreview,setStepDocumentPreview]=useState<StepDocumentPreview|null>(null);const[stepDocumentPreviewBusy,setStepDocumentPreviewBusy]=useState(false);const[evidenceZoom,setEvidenceZoom]=useState(1);const[documentReviewEnabled,setDocumentReviewEnabled]=useState(()=>{try{return typeof window!=='undefined'&&window.localStorage.getItem('customsOsDocumentReviewV1')==='1'}catch{return false}});
const formDraft=useAutosavedDraft(
 formDraftKey(user?.id,`pre-declaration:${shipmentId}`,profile?.organization_id),
 {values,paste,needed,customsOfficeId,customsRegime},
 (draft:{values?:V;paste?:string;needed?:string;customsOfficeId?:string;customsRegime?:string})=>{
  if(draft.values){const receiptDate=normalizePreDeclarationDate(draft.values.warehouseReceiptDate);setDateWarnings(receiptDate.valid?{}:{warehouseReceiptDate:receiptDate.raw});setValues({...blank,...draft.values,regDate:resolveRegistrationOrderDate(registrationOrderDateRef.current,draft.values.regDate),warehouseReceiptDate:receiptDate.value});}
  setPaste(draft.paste||'');
  setNeeded(draft.needed||'');
  if(typeof draft.customsOfficeId==='string')setCustomsOfficeId(draft.customsOfficeId);
  if(typeof draft.customsRegime==='string')setCustomsRegime(draft.customsRegime);
  setRegistered(false);
 },
);
const load=async()=>{if(!shipmentId){setStatus('شناسه محموله وجود ندارد. این مرحله فقط از مرحله ۱ فراخوانی می‌شود.');return}setBusy(true);setStatus('در حال دریافت اطلاعات از Cloudflare D1…');try{const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{credentials:'same-origin',cache:'no-store'});const payload=await response.json().catch(()=>({}));if(!response.ok||!payload.ok)throw new Error(payload.error||'دریافت اطلاعات مرحله ۲ از Cloudflare D1 ناموفق بود.');const s=payload.shipment as Shipment;const saved=payload.saved as any;const linkedOrder=payload.registrationOrder as RegistrationOrderShared|null;const serverOrderDate=resolveRegistrationOrderDate(linkedOrder?.order_date,saved?.registration_order_date_shamsi);const warehouseDateResult=normalizePreDeclarationDate(saved?.warehouse_receipt_date_shamsi||'');setDateWarnings(warehouseDateResult.valid?{}:{warehouseReceiptDate:warehouseDateResult.raw});registrationOrderDateRef.current=serverOrderDate;setShipment(s);setRegistrationOrder(linkedOrder);setRegistrationOrders((payload.registrationOrders||[]) as RegistrationOrderShared[]);setClientName(payload.clientName||'');setOffices((payload.offices||[]) as CustomsOffice[]);const documents=(payload.documents||[]) as Doc[];setDocs(documents);const loadedEvidence=(payload.fieldEvidence||[]) as DeclarationFieldEvidence[];setFieldEvidence(loadedEvidence);try{const sampleResponse=await fetch('/api/pdf-recognition/samples',{credentials:'same-origin',cache:'no-store'});const samplePayload=await sampleResponse.json().catch(()=>({}));if(sampleResponse.ok&&samplePayload.ok){const samples=(samplePayload.samples||[]) as RecognitionSample[];const stageTwoKeys=new Set(fields.map(([key])=>key));const usableSamples=samples.filter(sample=>Array.isArray(sample.field_mappings)&&sample.field_mappings.some(mapping=>stageTwoKeys.has(mapping.field_key))&&Array.isArray(sample.features?.pages)&&sample.features.pages.length>0);setRecognitionSamples(usableSamples);setRecognitionSamplesStatus(usableSamples.length?usableSamples.length.toLocaleString('fa-IR')+' الگوی دارای فیلدهای مرحله دوم از آزمایشگاه تشخیص بارگذاری شد.':'برای فیلدهای مرحله دوم هنوز نمونه دارای نقشه فیلد ثبت نشده است؛ نوع سند و فیلدهای آن را در آزمایشگاه تشخیص تکمیل کن.')}else{setRecognitionSamples([]);setRecognitionSamplesStatus('دریافت الگوهای آزمایشگاه تشخیص ممکن نشد؛ استخراج بدون نقشه نمونه انجام می‌شود.')}}catch{setRecognitionSamples([]);setRecognitionSamplesStatus('دریافت الگوهای آزمایشگاه تشخیص ممکن نشد؛ استخراج بدون نقشه نمونه انجام می‌شود.')}
 const loadedConflicts:Record<string,string[]>={};const verifiedValues:V={...blank};
 fields.forEach(([key])=>{
  const rows=loadedEvidence.filter(item=>item.field_key===key&&item.verification_status!=='no_source');
  const sourceValues=[...new Map(rows.map(item=>String(item.extracted_value||'').trim()).filter(usable).map(value=>[value.toLocaleLowerCase('fa'),value])).values()];
  if(sourceValues.length>1)loadedConflicts[key]=sourceValues;
  const approved=[...new Map(loadedEvidence.filter(item=>item.field_key===key&&(item.verification_status==='confirmed'||item.verification_status==='edited')).map(item=>String(item.confirmed_value||'').trim()).filter(usable).map(value=>[value.toLocaleLowerCase('fa'),value])).values()];
  if(approved.length===1)verifiedValues[key]=approved[0];
  else if(approved.length>1)loadedConflicts[key]=approved;
 });
 setFieldConflicts(loadedConflicts);
 if(Object.values(verifiedValues).some(usable))setValues(previous=>({...previous,...verifiedValues}));const pendingArchiveCount=documents.filter(document=>!document.file_asset_id).length;const preserveLocalDraft=!saved&&(formDraft.hasDraftRef.current||['saving','saved','restored'].includes(formDraft.statusRef.current));if(saved&&!preserveLocalDraft){const recoveredBank=parsePreDeclarationDocumentText(String(saved.source_text||''));formDraft.clearDraft();setCustomsOfficeId(String(saved.customs_office_id||s.customs_office_id||''));setCustomsRegime(String(saved.customs_regime||s.case_customs_regime||''));setValues({vesselType:normalizeVesselType(saved.vessel_type),regNumber:linkedOrder?.order_number||saved.registration_order_no||'',regDate:serverOrderDate,packageCount:saved.package_count==null?'':String(saved.package_count),warehouseReceiptNo:saved.warehouse_receipt_no||'',warehouseReceiptDate:warehouseDateResult.value,cargoDescription:saved.cargo_description||'',originCountry:saved.origin_country||'',transactionCountry:saved.transaction_country||'',deliveryTerm:saved.delivery_term||'',invoiceAmount:saved.invoice_amount==null?'':String(saved.invoice_amount),invoiceCurrency:saved.invoice_currency||linkedOrder?.currency||'',bankBranchCode:saved.bank_branch_code||recoveredBank.bankBranchCode||linkedOrder?.bank_branch_code||'',bankName:saved.bank_name||recoveredBank.bankName||linkedOrder?.bank_name||'',bankBranch:saved.bank_branch||recoveredBank.bankBranch||linkedOrder?.bank_branch||'',lcNumber:linkedOrder?.payment_instrument_code||((saved.lc_number&&saved.lc_number!=='---')?saved.lc_number:recoveredBank.lcNumber)||'',sataCode:saved.sata_code||'',dutyRate:saved.duty_rate==null?'':String(saved.duty_rate),tariffCode:saved.tariff_code||linkedOrder?.tariff_code||'',netWeight:saved.net_weight_kg==null?'':String(saved.net_weight_kg),grossWeight:saved.gross_weight_kg==null?'':String(saved.gross_weight_kg),billOfLading:saved.bill_of_lading||'',insuranceIrr:saved.insurance_irr==null?'':String(saved.insurance_irr)});setNeeded(saved.required_documents||'');setRegistered(true)}else if(!preserveLocalDraft){formDraft.clearDraft();setCustomsOfficeId(String(s.customs_office_id||''));setCustomsRegime(String(s.case_customs_regime||''));setValues(v=>({...v,regNumber:linkedOrder?.order_number||v.regNumber||'',regDate:serverOrderDate||gregorianOrderDateToJalali(v.regDate),invoiceCurrency:linkedOrder?.currency||v.invoiceCurrency||'',tariffCode:linkedOrder?.tariff_code||v.tariffCode||'',packageCount:s.cargo_count==null?'':String(Math.round(s.cargo_count)),netWeight:s.net_weight_kg==null?'':weightKg(s.net_weight_kg),grossWeight:s.gross_weight_kg==null?'':weightKg(s.gross_weight_kg),billOfLading:s.bill_of_lading_no||''}));setRegistered(false)}setValues(previous=>({...previous,regDate:resolveRegistrationOrderDate(registrationOrderDateRef.current,previous.regDate),billOfLading:previous.billOfLading||s.bill_of_lading_no||''}));setStatus('اطلاعات محموله، اسناد، گمرک و ثبت سفارش از D1 دریافت شد.'+(pendingArchiveCount?' · '+pendingArchiveCount.toLocaleString('fa-IR')+' سند هنوز نسخه تلگرامی قابل‌دریافت ندارد.':''))}catch(e:any){setStatus(e?.message||'دریافت اطلاعات ناموفق بود')}finally{setBusy(false)}};
useEffect(()=>{void load()},[shipmentId]);
const set=(k:string,v:string)=>{setRegistered(false);if(k==='regDate'||k==='warehouseReceiptDate'){const result=normalizePreDeclarationDate(v);setDateWarnings(previous=>{const next={...previous};if(result.valid)delete next[k];else next[k]=result.raw;return next});setValues(p=>({...p,[k]:result.value}));return;}setValues(p=>({...p,[k]:k==='netWeight'||k==='grossWeight'?weightKg(v):k==='vesselType'?normalizeVesselType(v):v}))};

const linkRegistrationOrder=async(orderId:string)=>{
 if(!shipmentId||linkingRegistrationOrder)return;
 setLinkingRegistrationOrder(true);setStatus(orderId?'در حال اتصال ثبت سفارش به محموله در Cloudflare D1…':'در حال برداشتن اتصال ثبت سفارش…');
 try{
  const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/registration-order',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({registrationOrderId:orderId||null})});
  const payload=await response.json().catch(()=>({}));
  const errors:Record<string,string>={REGISTRATION_ORDER_NOT_FOUND:'ثبت سفارش در سازمان جاری پیدا نشد.',REGISTRATION_ORDER_CLOSED:'ثبت سفارش انتخاب‌شده بسته شده و قابل اتصال نیست.',REGISTRATION_ORDER_CLIENT_MISMATCH:'ثبت سفارش متعلق به صاحب کالای دیگری است و به این محموله متصل نشد.',REGISTRATION_ORDER_LINK_FORBIDDEN:'مجوز اتصال ثبت سفارش برای این نقش وجود ندارد.'};
  if(!response.ok||!payload.ok)throw new Error(errors[payload.error]||payload.error||'ذخیره اتصال ثبت سفارش ناموفق بود.');
  const linked=payload.registrationOrder as RegistrationOrderShared|null;
  setRegistrationOrder(linked);setShipment(previous=>previous?({...previous,registration_order_id:linked?.id||null}):previous);
  registrationOrderDateRef.current=linked?gregorianOrderDateToJalali(linked.order_date):'';
  setValues(previous=>({...previous,regNumber:linked?.order_number||(registrationOrder?.order_number===previous.regNumber?'':previous.regNumber),regDate:linked?resolveRegistrationOrderDate(registrationOrderDateRef.current,previous.regDate):previous.regDate,invoiceCurrency:linked?.currency||previous.invoiceCurrency,tariffCode:linked?.tariff_code||previous.tariffCode,bankBranchCode:linked?.bank_branch_code||previous.bankBranchCode||'',bankName:linked?.bank_name||previous.bankName||'',bankBranch:linked?.bank_branch||previous.bankBranch||'',lcNumber:linked?.payment_instrument_code||previous.lcNumber||''}));
  setRegistered(false);setStatus(linked?'ثبت سفارش با موفقیت به محموله متصل و در D1 ذخیره شد. شماره ثبت سفارش: '+linked.order_number:'اتصال ثبت سفارش از این محموله برداشته شد؛ اطلاعات اصلی ثبت سفارش حذف نشد.');
 }catch(error){setStatus(error instanceof Error?error.message:'اتصال ثبت سفارش ناموفق بود.');}
 finally{setLinkingRegistrationOrder(false);}
};
const extractAll=async()=>{
 if(!shipmentId)return setStatus('از مرحله ۱ یک محموله را انتخاب کنید.');
 if(!docs.length)return setStatus('برای این محموله سندی ثبت نشده است.');
 const processDocs=docs.filter(d=>Boolean(d.file_asset_id));
 if(!processDocs.length)return setStatus('برای این محموله هنوز هیچ فایل قابل‌دریافتی در آرشیو تلگرام وجود ندارد. اسناد بدون نسخهٔ آرشیوی باید ابتدا به تلگرام منتقل شوند.');
 if(!profile?.organization_id)return setStatus('سازمان کاربر مشخص نیست.');
 setBusy(true);setRegistered(false);setDateWarnings({});setStatus('در حال آماده‌سازی اسناد قبض انبار برای تحلیل هوش مصنوعی Cloudflare…');
 const usable=(value:unknown)=>{const s=String(value??'').trim();return !!s&&!/^x{2,}$/i.test(s)&&s!=='—'&&s!=='-'};
 const schema=fields.map(([key,label])=>({key,label,...(key==='vesselType'?{options:['ایرانی','خارجی']}: {})}));
 const requestAi=async(payload:Record<string,unknown>)=>{
  const response=await fetch('/api/ai',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},cache:'no-store',body:JSON.stringify({
   provider:aiProvider,extraction:true,query:'از سند قبض انبار و اسناد مرتبط همین محموله فقط مقادیر واقعی فیلدهای فرم مرحله دوم را استخراج کن. هیچ شناسه، تاریخ، وزن، مبلغ یا کد را حدس نزن؛ مقادیر ناخوانا را حذف کن. شماره و تاریخ قبض انبار را در اولویت قرار بده.',
   formSchema:schema,
   page_context:'مرحله ۲ Customs OS · ورود اطلاعات قبض انبار. محموله: '+String(shipment?.display_name||shipmentId)+' · صاحب کالا: '+String(clientName||'نامشخص')+' · شماره بارنامه: '+String(shipment?.bill_of_lading_no||'نامشخص')+' · شماره ثبت سفارش: '+String(registrationOrder?.order_number||values.regNumber||'نامشخص')+'. اطلاعات بانکی ثبت سفارش مادر را فقط در صورت مشاهده در سند یا وجود در فرم حفظ کن؛ داده‌های موجود فرم نباید بازنویسی شوند. فایل فقط در همین درخواست پردازش می‌شود و ذخیره خودکار انجام نده.',
   ...payload,
  })});
  const result=await response.json().catch(()=>({error:'INVALID_RESPONSE'})) as {error?:string;message?:string;answer?:string;data?:Record<string,string>|null;status?:string;provider?:string;model?:string};
  if(!response.ok){
   const messages:Record<string,string>={
    UNAUTHORIZED:'نشست ورود معتبر نیست؛ دوباره وارد شو.',
    AI_AUTH_NOT_CONFIGURED:'اتصال احراز هویت D1 در Worker آماده نیست.',
    AI_NOT_CONFIGURED:'اتصال Cloudflare AI در Worker آماده نیست؛ تنظیم AI binding را بررسی کن.',
    AI_RATE_LIMITED:'سهمیه درخواست هوش مصنوعی موقتاً تمام شده است؛ کمی بعد دوباره تلاش کن.',
    AI_TIMEOUT:'پردازش سند بیش از زمان مجاز طول کشید؛ دوباره تلاش کن.',
    AI_INVALID_JSON:'خروجی مدل ساختار قابل‌خواندن نداشت.',
    AI_INVALID_DOCUMENT_IMAGES:'تصاویر صفحات PDF معتبر نبودند.',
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
 const results:Array<{name:string;data:V;answer:string}>=[];
 const failures:string[]=[];
 const templateFieldConflicts:Record<string,string[]>={};
  const templateOcrWarnings:string[]=[];
  let templateMatchedPages=0;
  let templateMappedFields=0;
  let localSourceFieldCount=0;
  let localOcrPageCount=0;
  const aiUnavailableMessages:string[]=[];
 for(let index=0;index<processDocs.length;index++){
  const d=processDocs[index];
  let documentOcrWorker:PdfOcrWorker|null=null;
   let documentOcrUnavailable=false;
   let aiUnavailableMessage='';
  try{
   const statusResponse=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:d.id,status:'processing'})});
   if(!statusResponse.ok)throw new Error('ثبت وضعیت استخراج سند در D1 ناموفق بود.');
   setStatus('در حال دریافت سند '+(index+1)+' از '+processDocs.length+' از آرشیو تلگرام: '+d.document_name);
   const fileResponse=await fetch('/api/files/'+encodeURIComponent(d.file_asset_id)+'/download',{credentials:'same-origin',cache:'no-store'});
   if(!fileResponse.ok){
    const detail=await fileResponse.json().catch(()=>({}));
    if(detail.error==='FILE_NOT_FOUND'||detail.error==='FILE_CONNECTION_MISSING')throw new Error('این سند هنوز نسخهٔ قابل‌دریافت در آرشیو تلگرام ندارد؛ ابتدا آرشیو سند را تکمیل کن.');
    throw new Error((detail.error||'دریافت فایل از آرشیو Cloudflare/Telegram ناموفق بود (HTTP '+fileResponse.status+').')+(detail.failureType?' ('+String(detail.failureType)+')':''));
   }
   const blob=await fileResponse.blob();
   if(blob.size<=0||blob.size>20*1024*1024)throw new Error('حجم سند باید بین صفر تا ۲۰ مگابایت باشد.');
   const fileName=d.original_file_name||d.document_name;
   const supportedMimes=['application/pdf','image/jpeg','image/png','image/webp'];
   const declaredMime=String(d.mime_type||'').toLowerCase();
   const blobMime=String(blob.type||'').toLowerCase();
   const extensionMime=fileName.toLowerCase().endsWith('.pdf')?'application/pdf':/\.jpe?g$/i.test(fileName)?'image/jpeg':fileName.toLowerCase().endsWith('.png')?'image/png':fileName.toLowerCase().endsWith('.webp')?'image/webp':'';
   const mime=supportedMimes.includes(declaredMime)?declaredMime:supportedMimes.includes(blobMime)?blobMime:extensionMime;
   const file=new File([blob],fileName,{type:mime});const normalizedDocumentType=String(d.document_type||'').toLocaleLowerCase('en').replace(/-/g,'_');const documentRecognitionSamples=normalizedDocumentType&&normalizedDocumentType!=='other'?recognitionSamples.filter(sample=>sample.document_type===normalizedDocumentType):recognitionSamples.filter(sample=>sample.document_type==='warehouse_receipt');
   const parsed:V={...blank};
   const invalidDateSources:Record<string,string>={};
   const conflicts=new Set<string>();
   const summaries:string[]=[];
   const evidenceByKey=new Map<string,Record<string,unknown>>();
   const mergePage=(data:Record<string,string>|null|undefined,answer:string)=>{
    if(answer.trim())summaries.push(answer.trim());
    for(const [key,raw] of Object.entries(data||{})){
     if(!fields.some(([field])=>field===key))continue;
     let value=String(raw||'').trim();
     if(key==='regDate'||key==='warehouseReceiptDate'){
      const normalized=normalizePreDeclarationDate(value);
      if(!normalized.valid){invalidDateSources[key]=normalized.raw;continue;}
      value=normalized.value;
     }
     if(!usable(value)||conflicts.has(key))continue;
     if(usable(parsed[key])&&String(parsed[key]).localeCompare(value,'fa',{sensitivity:'base'})!==0){
      templateFieldConflicts[key]=[...new Set([...(templateFieldConflicts[key]||[]),String(parsed[key]),value])];
      delete parsed[key];conflicts.add(key);evidenceByKey.delete(key);
     }else parsed[key]=value;
    }
   };
   if(mime==='application/pdf'||(d.original_file_name||d.document_name).toLowerCase().endsWith('.pdf')){
    const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;
    try{
     if(pdf.numPages>48)throw new Error('این PDF '+pdf.numPages+' صفحه دارد؛ حداکثر ۴۸ صفحه در هر نوبت تحلیل می‌شود.');
     const pageBatch:Array<{data:string;mime_type:string;page_number:number}>=[];
     const pageTextBatch:PdfPageEvidenceIndex[]=[];
     const mappedEvidenceBatch:PdfFieldEvidenceMatch[]=[];
     for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
      const page=await pdf.getPage(pageNumber);
      const baseViewport=page.getViewport({scale:1});
      let textItems:any[]=[];
      let pageEvidenceIndex:PdfPageEvidenceIndex;
      try{
       const textContent=await page.getTextContent();
       textItems=textContent.items as any[];
       pageEvidenceIndex=buildPdfPageEvidenceIndex(pageNumber,textContent.items as PdfEvidenceTextItem[],baseViewport.transform);
      }catch{
       pageEvidenceIndex=buildPdfPageEvidenceIndex(pageNumber,[],baseViewport.transform);
      }
      pageTextBatch.push(pageEvidenceIndex);
      const scale=Math.min(1.25,1700/baseViewport.width,2200/baseViewport.height);
      const viewport=page.getViewport({scale});
      const canvas=window.document.createElement('canvas');
      canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
      const context=canvas.getContext('2d');
      if(!context)throw new Error('مرورگر نتوانست تصویر صفحه PDF را آماده کند.');
      await page.render({canvasContext:context,viewport}).promise;
      let pageFeatures=buildDocumentPageFeatures(textItems,baseViewport.width,baseViewport.height);
      let pageSourceText=textItems.map((item:any)=>typeof item.str==='string'?item.str:'').filter(Boolean).join('\n');
      let positionedItems:PositionedPdfText[]=pageEvidenceIndex.segments.map(segment=>({text:segment.sourceText,box:segment.box}));
      let mappedSourceMethod:'pdf_text'|'ocr_word_box'='pdf_text';
      const nativeBoxes=pageEvidenceIndex.segments.filter(segment=>segment.box).length;
      const needsLocalOcr=pageFeatures.tokens.length<4||!pageEvidenceIndex.normalizedText||nativeBoxes<Math.min(4,pageEvidenceIndex.segments.length);
      if(needsLocalOcr&&!documentOcrUnavailable){
       try{
        if(!documentOcrWorker)documentOcrWorker=await createPdfOcrWorker();
        const ocrResult=await documentOcrWorker.recognize(canvas);
        const ocrData=ocrResult.data as any;
        pageSourceText=String(ocrData.text||'');
        const ocrWords=(ocrData.words||[]).filter((word:any)=>typeof word.text==='string'&&word.text.trim()&&(!Number.isFinite(Number(word.confidence))||Number(word.confidence)>=25));
        pageFeatures=buildDocumentPageFeaturesFromText(ocrData.text||'',ocrWords.map((word:any)=>({text:word.text,bbox:word.bbox,confidence:word.confidence})),canvas.width,canvas.height);
        positionedItems=ocrWords.map((word:any)=>({text:String(word.text||''),box:word.bbox?{x:Number(word.bbox.x0)/scale,y:Number(word.bbox.y0)/scale,width:(Number(word.bbox.x1)-Number(word.bbox.x0))/scale,height:(Number(word.bbox.y1)-Number(word.bbox.y0))/scale}:null}));
        pageEvidenceIndex=buildPdfPageEvidenceIndexFromPositionedText(pageNumber,positionedItems);
        pageTextBatch[pageTextBatch.length-1]=pageEvidenceIndex;
        mappedSourceMethod='ocr_word_box';
        localOcrPageCount++;
       }catch(error){
         documentOcrUnavailable=true;
        const detail=error instanceof Error?error.message:'خطای OCR محلی';
        if(!templateOcrWarnings.some(item=>item.startsWith(d.document_name+':')))templateOcrWarnings.push(d.document_name+': '+detail);
       }
      }
      // Deterministic field extraction runs on native PDF text and on local OCR text,
      // even when no laboratory template exists or a template did not match.
      if(pageSourceText.trim()){
       const localValues=parsePreDeclarationDocumentText(pageSourceText);
       for(const [key,rawValue] of Object.entries(localValues)){
        if(!fields.some(([field])=>field===key))continue;
        let localValue=String(rawValue||'').trim();
        if(key==='regDate'||key==='warehouseReceiptDate'){
         const normalized=normalizePreDeclarationDate(localValue);
         if(!normalized.valid){invalidDateSources[key]=normalized.raw;continue;}
         localValue=normalized.value;
        }
        if(!usable(localValue)||conflicts.has(key))continue;
        const source=findPdfFieldEvidence(key,localValue,[pageEvidenceIndex]);
        if(!source)continue;
        if(usable(parsed[key])&&String(parsed[key]).localeCompare(localValue,'fa',{sensitivity:'base'})!==0){
         templateFieldConflicts[key]=[...new Set([...(templateFieldConflicts[key]||[]),String(parsed[key]),localValue])];
         delete parsed[key];conflicts.add(key);evidenceByKey.delete(key);continue;
        }
        parsed[key]=localValue;
        evidenceByKey.set(key,{...source,verificationStatus:'pending'});
        localSourceFieldCount++;
       }
      }
      const matchedTemplate=documentRecognitionSamples.length?matchRecognitionSamplePage(pageFeatures,documentRecognitionSamples,0.38):null;
      if(matchedTemplate){
       templateMatchedPages++;
       const validKeys=new Set(fields.map(([key])=>key));
       const mappings=(matchedTemplate.sample.field_mappings||[]).filter(mapping=>Number(mapping.page_number)===matchedTemplate.samplePageNumber&&validKeys.has(mapping.field_key));
       for(const mapping of mappings){
        const evidence=extractMappedPdfFieldEvidence(mapping,pageNumber,baseViewport.width,baseViewport.height,positionedItems,mappedSourceMethod);
        if(evidence){mappedEvidenceBatch.push(evidence);templateMappedFields++;}
       }
      }
      let encoded=canvas.toDataURL('image/jpeg',0.68).split(',')[1]||'';
      if(encoded.length>2_200_000)encoded=canvas.toDataURL('image/jpeg',0.48).split(',')[1]||'';
      if(!encoded||encoded.length>2_500_000)throw new Error('حجم تصویر صفحه '+pageNumber+' برای ارسال به AI بیش از حد مجاز است.');
      pageBatch.push({data:encoded,mime_type:'image/jpeg',page_number:pageNumber});
      canvas.width=0;canvas.height=0;page.cleanup();
      if(pageBatch.length===6||pageNumber===pdf.numPages){
       setStatus((aiUnavailableMessage?'در حال تکمیل متن/OCR محلی صفحات ':'AI در حال خواندن صفحات ')+pageBatch[0].page_number+' تا '+pageBatch[pageBatch.length-1].page_number+' از '+pdf.numPages+' · '+d.document_name);
       const templateContext=mappedEvidenceBatch.map(item=>(fields.find(([field])=>field===item.key)?.[1]||item.key)+': '+item.quotedText).join(' · ');
       const sourceTextContext=pageTextBatch.map(page=>'صفحه '+page.pageNumber+': '+page.normalizedText).join('\n').slice(0,12000);
       let response:{data?:Record<string,string>|null;answer?:string}={data:{},answer:''};
       if(!aiUnavailableMessage){
        try{
         response=await requestAi({document_images:pageBatch,page_context:'مرحله ۲ · سند گمرکی مرتبط با قبض انبار · صفحات '+pageBatch[0].page_number+' تا '+pageBatch[pageBatch.length-1].page_number+' از '+pdf.numPages+' صفحه. فقط اطلاعات قابل مشاهده در همین صفحات را استخراج کن. متن منبع استخراج‌شده از PDF/OCR را دقیق‌تر از حدس تصویری در نظر بگیر و اگر خوانا نیست مقدار را خالی بگذار.'+(sourceTextContext?'\nمتن قابل جست‌وجوی همان صفحات (PDF متن‌دار یا OCR محلی):\n'+sourceTextContext:'')+(templateContext?'\nنواحی مشخص‌شده توسط کاربر در آزمایشگاه تشخیص: '+templateContext:'')});
        }catch(error){
         aiUnavailableMessage=error instanceof Error?error.message:'سرویس هوش مصنوعی در دسترس نیست.';
         if(Object.values(parsed).some(usable))summaries.push('هوش مصنوعی در دسترس نبود؛ مقادیر قابل استناد PDF/OCR محلی حفظ شدند.');
        }
       }
       const outputData:Record<string,string>={...(response.data||{})};
       const mappedGroups=new Map<string,PdfFieldEvidenceMatch[]>();
       for(const item of mappedEvidenceBatch)mappedGroups.set(item.key,[...(mappedGroups.get(item.key)||[]),item]);
       for(const [key,items] of mappedGroups){
        const distinct=[...new Map(items.map(item=>[item.quotedText.replace(/\s+/gu,' ').trim().toLocaleLowerCase('fa'),item])).values()];
        const aiValue=usable(outputData[key])?String(outputData[key]).trim():'';
        const supported=aiValue?distinct.filter(item=>isPdfFieldValueSupportedBySource(aiValue,item.quotedText)):[];
        if(distinct.length>1&&supported.length!==1){
         templateFieldConflicts[key]=[...new Set([...(templateFieldConflicts[key]||[]),...(aiValue?[aiValue]:[]),...distinct.map(item=>'مقدار در کادر آزمایشگاه: '+item.quotedText)])];
         conflicts.add(key);delete outputData[key];evidenceByKey.delete(key);
        }
       }
       const matchedEvidence=new Map(mapPdfFieldEvidence(outputData,pageTextBatch).map(item=>[item.key,item]));
       for(const [key,rawValue] of Object.entries(outputData)){
        if(!fields.some(([field])=>field===key)||!usable(rawValue)||conflicts.has(key))continue;
        const mappedMatches=mappedEvidenceBatch.filter(item=>item.key===key);
        const distinctMapped=[...new Map(mappedMatches.map(item=>[item.quotedText.replace(/\s+/gu,' ').trim().toLocaleLowerCase('fa'),item])).values()];
        const supportedMapped=distinctMapped.filter(item=>isPdfFieldValueSupportedBySource(rawValue,item.quotedText));
        if(distinctMapped.length>1&&supportedMapped.length!==1){
         templateFieldConflicts[key]=[...new Set([...(templateFieldConflicts[key]||[]),String(rawValue).trim(),...distinctMapped.map(item=>'مقدار در کادر آزمایشگاه: '+item.quotedText)])];
         conflicts.add(key);delete outputData[key];evidenceByKey.delete(key);
         continue;
        }
        const compatibleMapped=supportedMapped.length===1?supportedMapped[0]:null;
        const mapped=compatibleMapped||(distinctMapped.length===1?distinctMapped[0]:null);
        if(mapped&&!compatibleMapped){
         templateFieldConflicts[key]=[...new Set([...(templateFieldConflicts[key]||[]),String(rawValue).trim(),'مقدار در کادر آزمایشگاه: '+mapped.quotedText])];
         conflicts.add(key);delete outputData[key];
         evidenceByKey.set(key,{...mapped,value:String(rawValue).trim(),verificationStatus:'pending'});
         continue;
        }
        const native=matchedEvidence.get(key);
        if(compatibleMapped){
         outputData[key]=String(rawValue).trim();
         evidenceByKey.set(key,{...compatibleMapped,value:String(rawValue).trim(),verificationStatus:'pending'});
        }else if(native){
         evidenceByKey.set(key,{...native,value:String(rawValue).trim(),verificationStatus:'pending'});
        }else if(!evidenceByKey.has(key)){
         evidenceByKey.set(key,{key,value:String(rawValue).trim(),quotedText:'',pageNumber:null,boundingBox:null,sourceMethod:'manual',verificationStatus:'no_source'});
        }
       }
       for(const item of mappedEvidenceBatch){
        if(conflicts.has(item.key)||templateFieldConflicts[item.key])continue;
        if(usable(outputData[item.key]))continue;
        const mappedValues=parsePreDeclarationDocumentText(item.quotedText);
        const mappedValue=usable(mappedValues[item.key])?String(mappedValues[item.key]).trim():String(item.quotedText||'').trim();
        if(!usable(mappedValue))continue;
        outputData[item.key]=mappedValue;
        evidenceByKey.set(item.key,{...item,value:mappedValue,quotedText:item.quotedText,verificationStatus:'pending'});
       }
       mergePage(outputData,response.answer||'');
       pageBatch.length=0;
       pageTextBatch.length=0;
       mappedEvidenceBatch.length=0;
      }
     }
    }finally{await pdf.destroy();}
   }else if(['image/jpeg','image/png','image/webp'].includes(mime)){
    if(file.size>12*1024*1024)throw new Error('حجم تصویر برای استخراج مستقیم باید حداکثر ۱۲ مگابایت باشد.');
    const encoded=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const value=String(reader.result||'');const comma=value.indexOf(',');resolve(comma>=0?value.slice(comma+1):value)};reader.onerror=()=>reject(new Error('خواندن تصویر سند ناموفق بود.'));reader.readAsDataURL(file)});
    const response=await requestAi({document_data:encoded,document_mime_type:mime,document_file_name:file.name});
    for(const [key,raw] of Object.entries(response.data||{})){
     if(fields.some(([field])=>field===key)&&usable(raw))evidenceByKey.set(key,{key,value:String(raw).trim(),quotedText:'',pageNumber:null,boundingBox:null,sourceMethod:'manual',verificationStatus:'no_source'});
    }
    mergePage(response.data,response.answer||'');
   }else throw new Error('فقط PDF، JPEG، PNG و WebP برای استخراج هوشمند پشتیبانی می‌شوند.');
   if(Object.keys(invalidDateSources).length)setDateWarnings(previous=>({...previous,...invalidDateSources}));
   if(!Object.values(parsed).some(usable)){if(Object.keys(invalidDateSources).length)throw new Error('تاریخ خوانده‌شده معتبر نبود؛ فیلد تاریخ خالی ماند و مقدار خام برای بررسی نمایش داده شد.');throw new Error(aiUnavailableMessage||'از متن، OCR یا هوش مصنوعی هیچ فیلد قابل‌استفاده‌ای استخراج نشد. کیفیت تصویر یا نوع سند را بررسی کن.');}
   parsed.vesselType=normalizeVesselType(parsed.vesselType);
   parsed.netWeight=weightKg(parsed.netWeight);parsed.grossWeight=weightKg(parsed.grossWeight);
   const rows=toPreDeclarationExtractionRows(parsed).map(row=>({...row,label:fields.find(([key])=>key===row.key)?.[1]||row.key}));
   const saved=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:d.id,status:'completed',fields:rows,result:parsed,provider:aiProvider,evidence:Array.from(evidenceByKey.values())})});
   const savedBody=await saved.json().catch(()=>({}));
   if(!saved.ok||!savedBody.ok)throw new Error(savedBody.error||'ذخیره نتایج استخراج AI در D1 ناموفق بود.');
   results.push({name:d.document_name,data:parsed,answer:summaries.join(' · ')});
  }catch(error){
   const message=error instanceof Error?error.message:String(error);
   failures.push(d.document_name+': '+message);
   await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:d.id,status:'failed',error:message.slice(0,1000)})}).catch(()=>undefined);
  }finally{
   if(aiUnavailableMessage)aiUnavailableMessages.push(d.document_name+': '+aiUnavailableMessage);
   await documentOcrWorker?.terminate().catch(()=>undefined);
  }
 }
 if(!results.length){setStatus('هیچ‌کدام از '+processDocs.length+' سند با AI استخراج نشدند. '+failures.slice(0,3).join(' | '));setBusy(false);return;}
 const evidenceRefresh=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{credentials:'same-origin',cache:'no-store'}).then(response=>response.json()).catch(()=>null);
 if(evidenceRefresh?.ok)setFieldEvidence((evidenceRefresh.fieldEvidence||[]) as DeclarationFieldEvidence[]);
 const incoming:V={...blank};
 const dateConflicts:Record<string,string>={};
 const conflictsForUi:Record<string,string[]>={};
 fields.forEach(([key])=>{
  const candidates=[...new Map(results.map(result=>String(result.data?.[key]||'').trim()).filter(usable).map(value=>[value.toLocaleLowerCase('fa'),value])).values()];
  if(key==='regDate'||key==='warehouseReceiptDate'){
   if(candidates.length>1){dateConflicts[key]=candidates.join(' | ');conflictsForUi[key]=candidates;}
   else if(candidates.length===1)incoming[key]=candidates[0];
   return;
  }
  if(candidates.length>1)conflictsForUi[key]=candidates;
  else if(candidates.length===1)incoming[key]=candidates[0];
 });
  for(const [key,items] of Object.entries(templateFieldConflicts)){conflictsForUi[key]=[...new Set([...(conflictsForUi[key]||[]),...items])];incoming[key]='';}
  setFieldConflicts(conflictsForUi);
 if(Object.keys(dateConflicts).length){setDateWarnings(previous=>({...previous,...dateConflicts}));Object.keys(dateConflicts).forEach(key=>{incoming[key as keyof V]='';});}
 incoming.netWeight=weightKg(incoming.netWeight);incoming.grossWeight=weightKg(incoming.grossWeight);incoming.vesselType=normalizeVesselType(incoming.vesselType);
 if(!incoming.packageCount&&shipment?.cargo_count!=null)incoming.packageCount=String(Math.round(shipment.cargo_count));
 if(!incoming.netWeight&&shipment?.net_weight_kg!=null)incoming.netWeight=weightKg(shipment.net_weight_kg);
 if(!incoming.grossWeight&&shipment?.gross_weight_kg!=null)incoming.grossWeight=weightKg(shipment.gross_weight_kg);
 if(!incoming.billOfLading&&shipment?.bill_of_lading_no)incoming.billOfLading=shipment.bill_of_lading_no;
 const merged:V={...values};
 fields.forEach(([key])=>{if(usable(incoming[key])&&!usable(merged[key]))merged[key]=incoming[key]});
 setValues(merged);setExtracted(incoming);
 const conflicts=fields.filter(([key])=>new Set(results.map(result=>String(result.data?.[key]||'').trim()).filter(usable)).size>1);
 const aiSummary=results.map(result=>result.answer).filter(Boolean).join(' · ').slice(0,450);
 setStatus(results.length+' سند از '+processDocs.length+' سند '+(aiUnavailableMessages.length?'با متن/OCR محلی':'با Cloudflare AI')+' تحلیل شد و نتایج استخراج در D1 ثبت شد. '+(Object.values(incoming).filter(usable).length)+' فیلد به‌عنوان پیش‌نویس به فرم اضافه شد.'+(conflicts.length?' · '+conflicts.length+' فیلد بین اسناد اختلاف داشتند؛ مقدار حدسی انتخاب نشد.':'')+(docs.length>processDocs.length?' · '+(docs.length-processDocs.length)+' سند نسخه آرشیوی قابل دریافت ندارد.':'')+(failures.length?' · '+failures.length+' سند ناموفق: '+failures.slice(0,2).join('؛ '):'')+(aiSummary?' · '+aiSummary:'')+(recognitionSamples.length?' · تطبیق نمونه آزمایشگاه: '+templateMatchedPages.toLocaleString('fa-IR')+' صفحه و '+templateMappedFields.toLocaleString('fa-IR')+' ناحیه فیلد.':'')+(templateOcrWarnings.length?' · خطای OCR نمونه: '+templateOcrWarnings.slice(0,2).join('؛ '):'')+(localSourceFieldCount?' · فیلدهای استخراج‌شده از متن/OCR محلی: '+localSourceFieldCount.toLocaleString('fa-IR'):'')+(localOcrPageCount?' · صفحات OCRشده: '+localOcrPageCount.toLocaleString('fa-IR'):'')+(aiUnavailableMessages.length?' · خطای AI؛ نتایج محلی حفظ شد: '+aiUnavailableMessages.slice(0,2).join('؛ '):''));
 setBusy(false);
};
const openFieldEvidenceSource=async(evidence:DeclarationFieldEvidence,anchor?:HTMLElement)=>{
 const activeElement=anchor||window.document.activeElement;
 const anchorRect=activeElement instanceof HTMLElement?activeElement.getBoundingClientRect():null;
 if(!evidence.document_id||!evidence.page_number||!evidence.bounding_box_json)return;
 const sourceDocument=docs.find(item=>item.id===evidence.document_id&&item.source===evidence.document_source);
 if(!sourceDocument?.file_asset_id){setStatus('نسخه قابل دریافت سند در آرشیو پیدا نشد؛ منبع فقط به‌صورت اطلاعات متنی ثبت شده است.');return;}
 let box:{x:number;y:number;width:number;height:number};
 try{const parsed=JSON.parse(evidence.bounding_box_json);box={x:Number(parsed.x),y:Number(parsed.y),width:Number(parsed.width),height:Number(parsed.height)};}catch{setStatus('مختصات منبع معتبر نیست.');return;}
 if(![box.x,box.y,box.width,box.height].every(Number.isFinite)||box.x<0||box.y<0||box.width<=0||box.height<=0){setStatus('مختصات منبع معتبر نیست.');return;}
 setEvidenceReviewBusy('source:'+evidence.id);setStatus('در حال آماده‌سازی برش صفحه '+faDigits(evidence.page_number)+' از سند…');
 let pdf:any=null;
 try{
  const response=await fetch('/api/files/'+encodeURIComponent(sourceDocument.file_asset_id)+'/download',{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw new Error('دریافت سند از آرشیو ناموفق بود.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  const mime=(response.headers.get('content-type')||sourceDocument.mime_type||'').toLowerCase();
  if(!mime.includes('pdf')&&!/\.pdf$/i.test(sourceDocument.original_file_name||sourceDocument.document_name))throw new Error('پیش‌نمایش منبع فعلاً برای PDF پشتیبانی می‌شود.');
  pdf=await pdfjsLib.getDocument({data:bytes}).promise;
  if(evidence.page_number>pdf.numPages)throw new Error('شماره صفحه منبع از تعداد صفحات PDF بیشتر است.');
  const page=await pdf.getPage(evidence.page_number);
  const viewport=page.getViewport({scale:1.75});
  const canvas=window.document.createElement('canvas');
  canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
  const context=canvas.getContext('2d',{alpha:false});
  if(!context)throw new Error('ساخت پیش‌نمایش صفحه ممکن نشد.');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:context,viewport}).promise;
  const boxLeft=box.x*viewport.scale,boxTop=box.y*viewport.scale,width=box.width*viewport.scale,height=box.height*viewport.scale;
  const padding=56;
  const cropLeft=Math.max(0,Math.floor(boxLeft-padding)),cropTop=Math.max(0,Math.floor(boxTop-padding));
  const cropRight=Math.min(canvas.width,Math.ceil(boxLeft+width+padding)),cropBottom=Math.min(canvas.height,Math.ceil(boxTop+height+padding));
  const cropWidth=Math.max(1,cropRight-cropLeft),cropHeight=Math.max(1,cropBottom-cropTop);
  const crop=window.document.createElement('canvas');crop.width=cropWidth;crop.height=cropHeight;
  const cropContext=crop.getContext('2d');
  if(!cropContext)throw new Error('ساخت برش منبع ممکن نشد.');
  cropContext.drawImage(canvas,cropLeft,cropTop,cropWidth,cropHeight,0,0,cropWidth,cropHeight);
  cropContext.strokeStyle='#e11d48';cropContext.lineWidth=4;
  cropContext.strokeRect(boxLeft-cropLeft,boxTop-cropTop,width,height);
  const fieldLabel=fields.find(([key])=>key===evidence.field_key)?.[1]||evidence.field_key;
  const mobile=window.innerWidth<640;const panelWidth=mobile?window.innerWidth-24:420;const panelHeight=mobile?Math.min(460,window.innerHeight-24):460;const rect=anchorRect||{top:Math.max(12,(window.innerHeight-panelHeight)/2),right:12};const left=mobile?12:Math.max(12,Math.min(rect.right+12,window.innerWidth-panelWidth-12));const top=mobile?Math.max(12,window.innerHeight-panelHeight-12):Math.max(12,Math.min(rect.top,window.innerHeight-panelHeight-12));setEvidenceZoom(1);setEvidenceSourcePreview({image:crop.toDataURL('image/png'),quote:evidence.quoted_text,documentName:sourceDocument.document_name,pageNumber:evidence.page_number,fieldLabel,top,left});
  canvas.width=0;canvas.height=0;crop.width=0;crop.height=0;page.cleanup();
  setStatus('');
 }catch(error){
  setStatus(error instanceof Error?error.message:'نمایش منبع ناموفق بود.');
 }finally{
  await pdf?.destroy().catch(()=>undefined);
  setEvidenceReviewBusy('');
 }
};
const reviewFieldEvidence=async(evidence:DeclarationFieldEvidence,action:'confirm'|'edit')=>{
 const confirmedValue=action==='edit'?editingEvidenceValue.trim():evidence.extracted_value;
 if(action==='edit'&&!confirmedValue){setStatus('مقدار اصلاح‌شده را وارد کنید.');return;}
 setEvidenceReviewBusy(evidence.id);setStatus(action==='confirm'?'در حال ثبت تأیید منبع…':'در حال ثبت مقدار اصلاح‌شده…');
 try{
  const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/evidence/'+encodeURIComponent(evidence.id)+'/verify',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...(action==='edit'?{confirmedValue}: {})})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||!payload.ok)throw new Error(payload.error||'ثبت تأیید منبع ناموفق بود.');
  const updated=payload.evidence as Partial<DeclarationFieldEvidence>;
  setFieldEvidence(previous=>previous.map(item=>item.id===evidence.id?{...item,...updated}:item));
  setValues(previous=>({...previous,[evidence.field_key]:String(updated.confirmed_value||confirmedValue)}));
  setExtracted(previous=>({...previous,[evidence.field_key]:String(updated.extracted_value||evidence.extracted_value)}));
  setRegistered(false);setEditingEvidenceId('');setEditingEvidenceValue('');
  setStatus(action==='confirm'?'مقدار مستند تأیید شد و نام کاربر و زمان ثبت گردید.':'مقدار اصلاح‌شده ثبت شد؛ متن و مقدار خام سند حفظ شده‌اند.');
 }catch(error){
  setStatus(error instanceof Error?error.message:'ثبت تأیید منبع ناموفق بود.');
 }finally{setEvidenceReviewBusy('');}
};
const renderFieldSourceIcon=(fieldKey:string,fieldLabel:string)=>{
 const source=fieldEvidence.find(item=>item.field_key===fieldKey&&item.document_id&&item.page_number&&item.bounding_box_json&&item.verification_status!=='no_source');
 const canOpen=!!source?.document_id&&docs.some(document=>document.id===source.document_id&&document.source===source.document_source&&!!document.file_asset_id);
 return <button type="button" aria-label={'پیش‌نمایش منبع '+fieldLabel} title={canOpen?'مشاهده قسمت ثبت‌شده در سند':'برای این فیلد هنوز منبع قابل پیش‌نمایش ثبت نشده است'} disabled={!canOpen||!!evidenceReviewBusy} onClick={()=>source&&void openFieldEvidenceSource(source)} className={'mr-2 inline-flex h-7 w-7 items-center justify-center rounded-lg border app-border '+(canOpen?'text-blue-600 hover:bg-blue-500/10':'app-muted opacity-40')}><FileSearch size={15}/></button>;
};

const openStepDocumentPreview=React.useCallback(async(doc:Doc,pageNumber=1)=>{
 if(!doc.file_asset_id){setStatus('برای این سند نسخه قابل‌دریافت در آرشیو ثبت نشده است.');return;}
 setStepDocumentPreviewBusy(true);
 let pdf:any=null;
 let canvas:HTMLCanvasElement|null=null;
 try{
  const response=await fetch('/api/files/'+encodeURIComponent(doc.file_asset_id)+'/download',{credentials:'same-origin',cache:'no-store'});
  if(!response.ok)throw new Error('دریافت سند از آرشیو تلگرام ناموفق بود.');
  const blob=await response.blob();
  const fileName=doc.original_file_name||doc.document_name;
  const mime=(response.headers.get('content-type')||blob.type||doc.mime_type||'').toLowerCase();
  if(mime.includes('pdf')||/\.pdf$/i.test(fileName)){
   pdf=await pdfjsLib.getDocument({data:new Uint8Array(await blob.arrayBuffer())}).promise;
   const safePage=Math.max(1,Math.min(pdf.numPages,pageNumber));
   const page=await pdf.getPage(safePage);
   const base=page.getViewport({scale:1});
   const scale=Math.min(1.35,1100/base.width,1500/base.height);
   const viewport=page.getViewport({scale});
   canvas=window.document.createElement('canvas');
   canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
   const context=canvas.getContext('2d',{alpha:false});
   if(!context)throw new Error('ساخت پیش‌نمایش سند ممکن نشد.');
   context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
   await page.render({canvasContext:context,viewport}).promise;
   setStepDocumentPreview({documentId:doc.id,image:canvas.toDataURL('image/jpeg',0.88),documentName:doc.document_name,pageNumber:safePage,pageCount:pdf.numPages});
   page.cleanup();
  }else if(/^image\/(png|jpeg|webp)$/i.test(mime)||/\.(png|jpe?g|webp)$/i.test(fileName)){
   const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('خواندن تصویر سند ناموفق بود.'));reader.readAsDataURL(blob)});
   setStepDocumentPreview({documentId:doc.id,image,documentName:doc.document_name,pageNumber:1,pageCount:1});
  }else throw new Error('پیش‌نمایش این نوع فایل هنوز پشتیبانی نمی‌شود.');
  setStatus('');
 }catch(error){setStepDocumentPreview(null);setStatus(error instanceof Error?error.message:'پیش‌نمایش سند ناموفق بود.');}
 finally{if(canvas){canvas.width=0;canvas.height=0;}await pdf?.destroy().catch(()=>undefined);setStepDocumentPreviewBusy(false);}
},[]);
const suggestedStepDocument=docs.find(doc=>documentMatchesStep(doc,activeWorkflowStep));
const selectedStepDocumentId=Object.prototype.hasOwnProperty.call(stepDocumentSelections,activeWorkflowStep)?stepDocumentSelections[activeWorkflowStep]:suggestedStepDocument?.id||'';
const selectedStepDocument=docs.find(doc=>doc.id===selectedStepDocumentId)||null;
useEffect(()=>{
 if(!selectedStepDocumentId){setStepDocumentPreview(null);return;}
 const doc=docs.find(item=>item.id===selectedStepDocumentId);
 if(doc&&stepDocumentPreview?.documentId!==doc.id)void openStepDocumentPreview(doc,1);
},[activeWorkflowStep,docs,selectedStepDocumentId,openStepDocumentPreview,stepDocumentPreview?.documentId]);
const renderStepDocumentPanel=()=>{
 if(activeWorkflowStep==='customs')return null;
 const matches=docs.filter(doc=>documentMatchesStep(doc,activeWorkflowStep));
 return <section className="rounded-xl border app-border bg-[var(--surface-2)] p-3 sm:p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div><h3 className="font-black text-sm flex items-center gap-2"><FileText size={17}/>سند مرتبط با این بخش</h3><p className="mt-1 text-[10px] app-muted">{matches.length?'سندهای پیشنهادی بر اساس نوع و نام فایل مشخص شده‌اند؛ امکان انتخاب دستی هم وجود دارد.':'نوع سند به‌طور خودکار تشخیص داده نشد؛ سند مربوط را دستی انتخاب کن.'}</p></div>
   <select value={selectedStepDocumentId} onChange={event=>setStepDocumentSelections(previous=>({...previous,[activeWorkflowStep]:event.target.value}))} className="min-w-[180px] max-w-full rounded-lg border app-border bg-[var(--surface)] p-2 text-xs">
    <option value="">انتخاب سند مرتبط</option>{docs.map(doc=><option key={doc.id} value={doc.id}>{doc.document_name}</option>)}
   </select>
  </div>
  {selectedStepDocument? <div className="rounded-lg border app-border bg-[var(--surface)] p-2">
   <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><b dir="auto">{selectedStepDocument.document_name}</b><span className="app-muted">{selectedStepDocument.original_file_name}</span></div>
   {stepDocumentPreviewBusy?<div className="py-8 text-center text-xs app-muted"><Loader2 className="inline ml-2 animate-spin" size={16}/>در حال آماده‌سازی تصویر سند…</div>:stepDocumentPreview?.documentId===selectedStepDocument.id?<>
    <div className="mt-2 overflow-auto rounded-lg bg-neutral-100 p-2 text-center"><img src={stepDocumentPreview.image} alt={'پیش‌نمایش '+selectedStepDocument.document_name} className="mx-auto max-h-[48vh] max-w-full object-contain"/></div>
    <div className="mt-2 flex items-center justify-between gap-2 text-[10px] app-muted"><span>صفحه {faDigits(stepDocumentPreview.pageNumber)} از {faDigits(stepDocumentPreview.pageCount)}</span><div className="flex gap-2"><button type="button" disabled={stepDocumentPreview.pageNumber<=1||stepDocumentPreviewBusy} onClick={()=>void openStepDocumentPreview(selectedStepDocument,stepDocumentPreview.pageNumber-1)} className="rounded-md border app-border px-3 py-1.5 disabled:opacity-40">صفحه قبل</button><button type="button" disabled={stepDocumentPreview.pageNumber>=stepDocumentPreview.pageCount||stepDocumentPreviewBusy} onClick={()=>void openStepDocumentPreview(selectedStepDocument,stepDocumentPreview.pageNumber+1)} className="rounded-md border app-border px-3 py-1.5 disabled:opacity-40">صفحه بعد</button></div></div>
   </>:<div className="py-5 text-center text-xs app-muted">پیش‌نمایش آماده نیست.</div>}
  </div>:<div className="rounded-lg border border-dashed app-border p-5 text-center text-xs app-muted">برای نمایش تصویر، ابتدا سند مربوط به این مرحله را انتخاب کن. <Link to={'/documents?shipmentId='+encodeURIComponent(shipmentId)} className="mr-1 text-blue-600 underline">مدیریت اسناد</Link></div>}
 </section>;
};
const renderStepFields=(keys:string[],includeNeeded=false)=><div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">{fields.filter(([key])=>keys.includes(key)).map(([k,l])=><div key={k} className="text-xs app-muted"><span className="mb-1 flex items-center justify-between gap-2"><span>{l}</span>{renderFieldSourceIcon(k,l)}</span>{k==='vesselType'?<select value={normalizeVesselType(values[k])} onChange={e=>set(k,e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب کنید</option><option value="ایرانی">ایرانی</option><option value="خارجی">خارجی</option></select>:k==='regDate'||k==='warehouseReceiptDate'?<><JalaliDateField value={values[k]||''} onChange={v=>{set(k,v);setDateWarnings(previous=>{const next={...previous};delete next[k];return next;});}} label={l}/>{dateWarnings[k]&&<span className='mt-1 block rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[10px] text-amber-700'>تبدیل تاریخ ناموفق بود؛ فیلد خالی ماند. مقدار خام سند: <b dir='ltr'>{dateWarnings[k]}</b></span>}</>:k==='sataCode'?<><input value={values[k]||''} onChange={e=>set(k,e.target.value)} placeholder="در صورت دریافت، کد ساتای همین محموله را وارد کنید" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/><span className="mt-1 block text-[10px]">تا مراحل پیش از خروج قابل خالی ماندن است؛ کد ساتا برای هر محموله جداگانه ثبت می‌شود.</span></>:k==='insuranceIrr'?<div className="flex gap-2"><input inputMode="numeric" value={faDigits(values[k]||'')} onChange={e=>set(k,digits(e.target.value))} className="w-full min-w-0 rounded-xl border app-border bg-[var(--surface-2)] p-3"/><button type="button" aria-label="ماشین‌حساب مبلغ بیمه" title="ماشین‌حساب مبلغ بیمه" onClick={()=>setInsuranceCalcOpen(true)} className="shrink-0 rounded-xl border app-border bg-[var(--surface-2)] px-3"><Calculator size={18}/></button></div>:<input value={values[k]||''} onChange={e=>set(k,e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/>}{extracted[k]&&extracted[k]!==values[k]&&<span className="block mt-1 text-[10px] text-blue-500">خوانش: {extracted[k]}</span>}{renderFieldEvidence(k)}</div>)}{includeNeeded&&<label className="md:col-span-2 lg:col-span-3 text-xs app-muted"><span className="block mb-1">اطلاعات مورد نیاز</span><input value={needed} onChange={e=>{setRegistered(false);setNeeded(e.target.value)}} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label>}</div>;
const renderFieldEvidence=(fieldKey:string)=>{
 const rows=fieldEvidence.filter(item=>item.field_key===fieldKey);
 const conflicts=fieldConflicts[fieldKey]||[];
 if(!rows.length&&!conflicts.length)return null;
 return <div className="mt-2 space-y-2">
  {conflicts.length>1&&<div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[10px] text-amber-700"><b>اختلاف بین اسناد؛ مقدار خودکار انتخاب نشد:</b><div className="mt-1 flex flex-wrap gap-2">{conflicts.map(value=><span key={value} className="rounded-md border border-amber-500/30 px-2 py-1" dir="auto">{value}</span>)}</div></div>}
  {rows.length>0&&<div className="grid gap-2 sm:grid-cols-2">{rows.map(item=>{
   const sourceDocument=docs.find(document=>document.id===item.document_id&&document.source===item.document_source);
   const statusLabel=item.verification_status==='confirmed'?'تأییدشده':item.verification_status==='edited'?'اصلاح‌شده':item.verification_status==='no_source'?'بدون منبع':'در انتظار بررسی';const sourceMatchesExtracted=!!item.quoted_text&&isPdfFieldValueSupportedBySource(item.extracted_value,item.quoted_text);
   return <div key={item.id} className="rounded-lg border app-border bg-[var(--surface-2)] p-2 text-[10px]">
    <div className="flex flex-wrap items-center justify-between gap-1"><b>{sourceDocument?.document_name|| (item.document_id?'سند '+item.document_id.slice(0,8):'سند بدون منبع')}</b><span>{statusLabel}</span></div>
    <div className="mt-1">مقدار خوانده‌شده: <b dir="auto">{item.extracted_value||'—'}</b></div>
    {item.quoted_text&&<blockquote className="mt-1 border-r-2 border-blue-500/60 pr-2 text-[10px] leading-5" dir="auto">«{item.quoted_text}»</blockquote>}{item.verification_status==='pending'&&item.quoted_text&&!sourceMatchesExtracted&&<div className="mt-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-amber-700">مقدار AI با متن کادر مشخص‌شده در آزمایشگاه/سند تطبیق ندارد؛ تأیید مستقیم غیرفعال است. ابتدا مقدار را بررسی و اصلاح کن.</div>}
    <div className="mt-1 text-[9px] app-muted">صفحه: {item.page_number?faDigits(item.page_number):'—'} · مدل: {item.provider||'نامشخص'} · روش: {item.source_method==='pdf_text'?'متن PDF':item.source_method==='ocr_word_box'?'کادر OCR':'دستی/بدون تطبیق'}</div>
    {item.verification_status==='no_source'?<div className="mt-1 text-amber-700">منبع دقیق در متن سند پیدا نشد؛ این مقدار هنوز قابل تأیید مستند نیست.</div>:item.verification_status==='pending'&&['owner','admin','broker','accountant','warehouse'].includes(String(profile?.role||''))?<div className="mt-2 flex flex-wrap gap-1">
     {item.page_number&&item.bounding_box_json&&<button type="button" disabled={evidenceReviewBusy==='source:'+item.id||!!evidenceReviewBusy} onClick={event=>void openFieldEvidenceSource(item,event.currentTarget)} className="rounded-md border app-border px-2 py-1">منبع</button>}
     <button type="button" disabled={!!evidenceReviewBusy||!sourceMatchesExtracted} onClick={()=>void reviewFieldEvidence(item,'confirm')} className="rounded-md bg-emerald-600 px-2 py-1 text-white disabled:opacity-40">تأیید</button>
     <button type="button" disabled={!!evidenceReviewBusy} onClick={()=>{setEditingEvidenceId(item.id);setEditingEvidenceValue(item.extracted_value)}} className="rounded-md border app-border px-2 py-1">ویرایش</button>
    </div>:<div className="mt-1 text-emerald-700">مقدار نهایی: <b dir="auto">{item.confirmed_value||item.extracted_value}</b> · تأییدکننده: {item.confirmed_by||'—'} · {item.confirmed_at?new Date(item.confirmed_at).toLocaleString('fa-IR'):''}</div>}
    {editingEvidenceId===item.id&&item.verification_status==='pending'&&<div className="mt-2 space-y-1"><input value={editingEvidenceValue} onChange={event=>setEditingEvidenceValue(event.target.value)} className="w-full rounded-md border app-border bg-[var(--surface)] p-2 text-xs"/><div className="flex gap-1"><button type="button" disabled={!!evidenceReviewBusy} onClick={()=>void reviewFieldEvidence(item,'edit')} className="rounded-md bg-blue-600 px-2 py-1 text-white">ثبت اصلاح</button><button type="button" onClick={()=>{setEditingEvidenceId('');setEditingEvidenceValue('')}} className="rounded-md border app-border px-2 py-1">لغو</button></div></div>}
   </div>;
  })}</div>}
 </div>;
};
const applyPaste=()=>{const parsed=parseSmartPaste(paste);const next={...values};const warnings:Record<string,string>={};(['regDate','warehouseReceiptDate'] as const).forEach(key=>{const raw=parsed[key];if(raw){const result=normalizePreDeclarationDate(raw);parsed[key]=result.value;if(!result.valid)warnings[key]=result.raw;}});Object.entries(parsed).forEach(([k,v])=>{if(v)next[k]=v});setDateWarnings(warnings);setValues(next);setExtracted(parsed);setRegistered(false);setStatus(Object.keys(warnings).length?'تاریخ نامعتبر به فیلد منتقل نشد؛ مقدار خام برای بررسی نمایش داده شده است.':'Smart Paste اعمال شد؛ اطلاعات را کنترل و سپس ذخیره کنید.')};

const goToWorkflowStep=(direction:number)=>{const currentIndex=Math.max(0,workflowSteps.findIndex(step=>step.id===activeWorkflowStep));const nextIndex=(currentIndex+direction+workflowSteps.length)%workflowSteps.length;setActiveWorkflowStep(workflowSteps[nextIndex].id);};
const activeWorkflowStepConfig=workflowSteps.find(step=>step.id===activeWorkflowStep)||workflowSteps[0];
const output=useMemo(()=>{const v=(k:string)=>values[k]||'—';return 'نوع کشتی: '+v('vesselType')+'\n\nشماره ثبت سفارش: '+(registrationOrder?.order_number||v('regNumber'))+'\nتاریخ ثبت سفارش: '+v('regDate')+'\n\nتعداد: '+v('packageCount')+'\nشماره قبض انبار: '+v('warehouseReceiptNo')+'\nتاریخ قبض انبار: '+v('warehouseReceiptDate')+'\n\nشرح کالا: '+v('cargoDescription')+'\nکشور مبدا: '+v('originCountry')+'\nکشور طرف معامله: '+v('transactionCountry')+'\nشرایط تحویل: '+v('deliveryTerm')+'\nمبلغ کل فاکتور این محموله: '+v('invoiceAmount')+'\nارز: '+v('invoiceCurrency')+'\n\nاطلاعات بانکی مشترک ثبت سفارش:\nکد شعبه: '+(values.bankBranchCode||registrationOrder?.bank_branch_code||'—')+'\nنام بانک: '+(values.bankName||registrationOrder?.bank_name||'—')+'\nشعبه: '+(values.bankBranch||registrationOrder?.bank_branch||'—')+'\nکد ابزار پرداخت / اعتبار اسنادی: '+(values.lcNumber||registrationOrder?.payment_instrument_code||'—')+'\n\nماخذ حقوق ورودی: '+v('dutyRate')+'\nکد تعرفه کالا: '+v('tariffCode')+'\nوزن خالص این محموله: '+v('netWeight')+' کیلوگرم\nوزن ناخالص این محموله: '+v('grossWeight')+' کیلوگرم\nشماره بارنامه: '+v('billOfLading')+'\nکد ساتا این محموله: '+v('sataCode')+'\nبیمه (ریال): '+v('insuranceIrr')+'\n\nاطلاعات مورد نیاز: '+(needed||'—')},[values,needed,registrationOrder]);
const save=async()=>{if(!shipmentId)return setStatus('شناسه محموله وجود ندارد.');if(Object.keys(dateWarnings).some(key=>key==='warehouseReceiptDate'||key==='regDate'))return setStatus('ذخیره متوقف شد: تاریخ نامعتبر باید اصلاح شود. مقدار خام سند در کنار فیلد نمایش داده شده است.');if(!customsOfficeId)return setStatus('گمرک محل اظهار را انتخاب کنید؛ هر محموله باید گمرک مشخص داشته باشد.');if(!customsRegime)return setStatus('رویه گمرکی را انتخاب کنید؛ اطلاعات قبل اظهار بدون رویه ذخیره نمی‌شود.');if(!profile?.organization_id)return setStatus('سازمان کاربر مشخص نیست.');setBusy(true);setStatus('در حال ذخیره دائمی اطلاعات در Cloudflare D1...');try{const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({customsOfficeId,customsRegime,values,needed,sourceMethod:paste.trim()?'smart-paste':'manual',sourceText:paste.trim()||null})});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||'ذخیره اطلاعات گمرکی در D1 ناموفق بود.');formDraft.clearDraft();setRegistered(true);setStatus('اطلاعات گمرکی در Cloudflare D1 ذخیره شد؛ این مرحله دیگر از Supabase استفاده نمی‌کند.')}catch(e:any){setStatus(e?.message||'ذخیره اطلاعات گمرکی ناموفق بود')}finally{setBusy(false)}};
const copy=async()=>{try{await navigator.clipboard.writeText(output);setCopied(true);setTimeout(()=>setCopied(false),1800)}catch{setStatus('کپی متن در این مرورگر انجام نشد.')}};
const reset=()=>{formDraft.clearDraft(true,{values:{...blank},paste:'',needed:'',customsOfficeId:'',customsRegime:''});setCustomsOfficeId('');setCustomsRegime('');setValues({...blank});setExtracted({...blank});setNeeded('');setPaste('');setRegistered(false);setStatus('')};
return <main dir="rtl" className="native-workflow-screen min-h-screen p-4 sm:p-6 lg:p-8" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-6xl mx-auto space-y-5">
<header className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs app-muted">مرحله ۲</div><h1 className="text-2xl font-black">ورود اطلاعات قبض انبار</h1><p className="text-xs app-muted mt-1">{shipment?.display_name||'محموله'} · صاحب کالا: {clientName||'—'} · گمرک: {offices.find(o=>o.id===customsOfficeId)?.name||'تعیین نشده'} · رویه: {customsRegimes.find(x=>x[0]===customsRegime)?.[1]||'تعیین نشده'} · اطلاعات از اسناد همین محموله استخراج می‌شود.</p><div className="mt-2"><FormDraftIndicator status={formDraft.status} onSave={formDraft.saveDraftNow}/></div></div><div className="flex gap-2"><Link to={'/documents?shipmentId='+encodeURIComponent(shipmentId)} className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold"><FileSearch className="inline ml-1" size={16}/>اسناد محموله</Link><Link to="/operations" className="px-4 py-2 rounded-xl border app-border">شروع عملیات</Link></div></header>
{profile?.role==='owner'&&<div className="flex justify-start"><button type="button" aria-pressed={documentReviewEnabled} onClick={()=>setDocumentReviewEnabled(current=>{const next=!current;try{window.localStorage.setItem('customsOsDocumentReviewV1',next?'1':'0')}catch{}return next})} className="rounded-xl border app-border px-3 py-2 text-xs font-bold">{documentReviewEnabled?'بستن کنترل پرونده اسناد':'نمایش کنترل پرونده اسناد'}</button></div>}
{documentReviewEnabled&&profile?.role==='owner'&&<CustomsShipmentDocumentReview documents={docs} evidence={fieldEvidence} fieldConflicts={fieldConflicts} values={values} paymentInstrumentCode={registrationOrder?.payment_instrument_code}/>}
{profile?.role==='owner'&&<CustomsPreDeclarationCompare shipmentId={shipmentId} documents={docs} values={values} registrationOrder={registrationOrder}/>}
<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="flex flex-wrap gap-3 items-end"><div className="flex-1 min-w-[220px]"><div className="text-xs app-muted mb-1">محموله انتخاب‌شده از مرحله ۱</div><div className="rounded-xl bg-[var(--surface-2)] p-3 font-bold">{shipment?.display_name||shipmentId||'—'}</div></div><div className="min-w-[180px] rounded-xl border app-border bg-[var(--surface-2)] p-3 text-xs"><span className="block text-[var(--muted)]">ارائه‌دهنده هوش مصنوعی</span><b className="mt-1 block">Cloudflare AI · پردازش رایگان</b><span className="mt-1 block text-[10px] text-[var(--muted)]">متن و OCR محلی مستقل از سرویس AI اجرا می‌شوند.</span></div><button disabled={busy||!docs.some(d=>Boolean(d.file_asset_id))} onClick={()=>void extractAll()} className="rounded-xl bg-[var(--primary)] text-white px-5 py-3 font-bold disabled:opacity-50"><Sparkles className="inline ml-1" size={17}/>{busy?'در حال تحلیل AI…':'استخراج هوشمند قبض انبار'}</button></div><div className="text-xs app-muted mt-2">تعداد اسناد: {docs.length} · Canonical: {docs.filter(d=>d.source==='shipment_documents').length} · Legacy fallback: {docs.filter(d=>d.source==='customs_documents').length} · فایل‌ها از آرشیو تلگرام خوانده می‌شوند و نتیجه فقط به‌صورت پیش‌نویس وارد فرم می‌شود.</div></section>
<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="flex items-center gap-2 mb-2"><ClipboardPaste size={18}/><b>Smart Paste</b></div><textarea value={paste} onChange={e=>setPaste(e.target.value)} placeholder="متن اطلاعات گمرکی را اینجا Paste کنید..." className="w-full min-h-48 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/><div className="flex justify-end mt-2"><button disabled={!paste.trim()} onClick={applyPaste} className="rounded-xl border app-border px-5 py-2.5 font-bold">اعمال Smart Paste</button></div></section>

<section className="rounded-2xl border app-border bg-[var(--surface)] p-4 sm:p-5 space-y-4">
 <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-black text-lg">فرم مرحله‌ای اطلاعات گمرکی</h2><p className="mt-1 text-xs app-muted">جابه‌جایی بین بخش‌ها آزاد است؛ هیچ فیلدی برای رفتن به مرحله بعد اجباری نیست.</p></div><span className="rounded-full bg-[var(--surface-2)] px-3 py-1 text-xs app-muted">مرحله {faDigits(workflowSteps.findIndex(step=>step.id===activeWorkflowStep)+1)} از {faDigits(workflowSteps.length)}</span></header>
 <nav aria-label="بخش‌های فرم مرحله دوم" className="grid grid-cols-2 sm:grid-cols-5 gap-2">{workflowSteps.map((step,index)=><button key={step.id} type="button" onClick={()=>setActiveWorkflowStep(step.id)} aria-current={activeWorkflowStep===step.id?'step':undefined} className={'min-h-[64px] rounded-xl border p-2 text-right transition-colors '+(activeWorkflowStep===step.id?'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300':'app-border bg-[var(--surface-2)] hover:border-blue-400')}><span className="block text-[10px] app-muted">بخش {faDigits(index+1)}</span><b className="mt-1 block text-xs sm:text-sm">{step.label}</b></button>)}</nav>
 <div className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs app-muted">{activeWorkflowStepConfig.description}</div>
 {activeWorkflowStep==='customs'&&<div className="space-y-3"><h3 className="font-black">محل اظهار و رویه گمرکی</h3><div className="grid sm:grid-cols-2 gap-3 mb-5"><label className="text-xs app-muted"><span className="block mb-1.5">گمرک محل اظهار *</span><select value={customsOfficeId} onChange={e=>setCustomsOfficeId(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="">انتخاب گمرک</option>{offices.filter(o=>o.is_active||o.id===customsOfficeId).map(o=><option key={o.id} value={o.id}>{o.code} · {o.name} — {o.city}{!o.is_active?' (غیرفعال؛ فقط برای سابقه)':''}</option>)}</select><span className="block mt-1">گمرکی که اظهارنامه در آن ثبت می‌شود.</span></label><label className="text-xs app-muted"><span className="block mb-1.5">رویه گمرکی *</span><select value={customsRegime} onChange={e=>setCustomsRegime(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="">انتخاب رویه</option>{customsRegimes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><span className="block mt-1">رویه برای محموله ذخیره می‌شود و به اظهارنامه منتقل خواهد شد.</span></label></div><div className="text-[10px] app-muted">انتخاب این موارد برای حرکت بین بخش‌ها اجباری نیست؛ اعتبارسنجی ذخیره طبق روال فعلی انجام می‌شود.</div></div>}
 {activeWorkflowStep==='registration'&&<div className="space-y-4"><h3 className="font-black">اتصال و اطلاعات ثبت سفارش</h3><section className="mb-5 rounded-xl border app-border bg-[var(--surface-2)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-black">اتصال ثبت سفارش به این محموله</h3><p className="mt-1 text-xs app-muted">ثبت سفارش را همین‌جا انتخاب کن؛ اتصال بلافاصله در رکورد محموله ذخیره می‌شود و در ورودهای بعدی نیز باقی می‌ماند.</p></div><Link to="/registration-orders" className="rounded-xl border app-border px-3 py-2 text-xs font-bold">مدیریت ثبت سفارش‌ها</Link></div><label className="mt-3 block text-xs app-muted"><span className="mb-1.5 block">ثبت سفارش مادر</span><select value={registrationOrder?.id||''} disabled={linkingRegistrationOrder||busy} onChange={event=>void linkRegistrationOrder(event.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface)] p-3 text-sm disabled:opacity-60"><option value="">بدون ثبت سفارش متصل</option>{registrationOrders.map(order=><option key={order.id||order.order_number} value={order.id||''} disabled={!order.id||!!order.is_closed}>{order.order_number}{order.currency?' · '+order.currency:''}{order.is_closed?' (بسته شده)':''}</option>)}</select></label>{linkingRegistrationOrder&&<div className="mt-2 text-xs app-muted"><Loader2 className="ml-1 inline animate-spin" size={14}/> در حال ذخیره اتصال…</div>}{registrationOrder?<div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm"><div>ثبت سفارش: <b dir="ltr">{registrationOrder.order_number}</b></div><div>بانک: <b>{registrationOrder.bank_name||'ثبت نشده'}</b></div><div>شعبه / کد: <b>{registrationOrder.bank_branch||'—'} · {registrationOrder.bank_branch_code||'—'}</b></div><div>کد ابزار پرداخت / LC: <b dir="ltr">{registrationOrder.payment_instrument_code||'ثبت نشده'}</b></div></div>:<div className="mt-3 text-xs text-amber-600">هنوز ثبت سفارش مادر به این محموله متصل نیست. از فهرست بالا یک ثبت سفارش متعلق به همین صاحب کالا را انتخاب کن.</div>}{recognitionSamplesStatus&&<div className="mt-3 border-t app-border pt-2 text-[10px] app-muted">{recognitionSamplesStatus}</div>}</section><h4 className="text-sm font-bold">اطلاعات ثبت سفارش و حساب بانکی</h4>{renderStepFields(['regNumber','regDate','bankBranchCode','bankName','bankBranch','lcNumber'])}{renderStepDocumentPanel()}</div>}
 {activeWorkflowStep==='warehouse'&&<div className="space-y-4"><h3 className="font-black">اطلاعات قبض انبار و مشخصات کالا</h3>{renderStepDocumentPanel()}{renderStepFields(['vesselType','packageCount','warehouseReceiptNo','warehouseReceiptDate','cargoDescription','originCountry','transactionCountry','deliveryTerm'])}</div>}
 {activeWorkflowStep==='invoice'&&<div className="space-y-4"><h3 className="font-black">ارزش و اطلاعات فاکتور</h3>{renderStepDocumentPanel()}{renderStepFields(['invoiceAmount','invoiceCurrency','insuranceIrr'])}</div>}
 {activeWorkflowStep==='other'&&<div className="space-y-4"><h3 className="font-black">حمل، تعرفه و اطلاعات تکمیلی</h3>{renderStepDocumentPanel()}{renderStepFields(['dutyRate','tariffCode','netWeight','grossWeight','billOfLading','sataCode'],true)}</div>}
 <footer className="flex flex-wrap items-center justify-between gap-2 border-t app-border pt-4">
  <button type="button" onClick={()=>goToWorkflowStep(-1)} className="inline-flex items-center gap-2 rounded-xl border app-border px-4 py-2.5 font-bold"><ChevronRight size={17}/>مرحله قبل</button>
  <div className="flex flex-wrap gap-2"><button type="button" onClick={reset} className="px-4 py-2.5 rounded-xl border app-border"><RotateCcw className="inline ml-1" size={16}/>پاک کردن فرم</button><button type="button" disabled={busy||!shipmentId} onClick={()=>void save()} className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold"><Save className="inline ml-1" size={17}/>{busy?'در حال ذخیره...':'ذخیره اطلاعات گمرکی'}</button></div>
  <button type="button" onClick={()=>goToWorkflowStep(1)} className="inline-flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 font-bold text-white">مرحله بعد<ChevronLeft size={17}/></button>
 </footer>
</section>

{evidenceSourcePreview&&<div className="fixed z-[120]" style={{top:evidenceSourcePreview.top,left:evidenceSourcePreview.left,width:'min(420px, calc(100vw - 24px))'}} role="dialog" aria-modal="false" aria-label="بزرگ‌نمایی منبع فیلد"><section className="max-h-[min(460px,calc(100vh-24px))] overflow-hidden rounded-2xl border app-border bg-[var(--surface)] p-3 shadow-2xl"><div className="flex items-center justify-between gap-2"><div className="min-w-0"><b className="block truncate text-xs">منبع فیلد: {evidenceSourcePreview.fieldLabel}</b><p className="mt-1 truncate text-[10px] app-muted">{evidenceSourcePreview.documentName} · صفحه {faDigits(evidenceSourcePreview.pageNumber)}</p></div><div className="flex shrink-0 items-center gap-1"><button type="button" onClick={()=>setEvidenceZoom(value=>Math.max(0.75,Number((value-0.25).toFixed(2))))} className="rounded-md border app-border p-1.5" aria-label="کوچک‌نمایی"><ZoomOut size={14}/></button><button type="button" onClick={()=>setEvidenceZoom(value=>Math.min(3,Number((value+0.25).toFixed(2))))} className="rounded-md border app-border p-1.5" aria-label="بزرگ‌نمایی"><ZoomIn size={14}/></button><button type="button" onClick={()=>setEvidenceSourcePreview(null)} className="rounded-md border app-border p-1.5" aria-label="بستن"><X size={14}/></button></div></div><div className="mt-2 max-h-[min(300px,50vh)] overflow-auto rounded-lg bg-neutral-100 p-2"><img src={evidenceSourcePreview.image} alt="بزرگ‌نمایی محدوده مشخص‌شده در سند" style={{width:(evidenceZoom*100)+'%',maxWidth:'none'}} className="mx-auto rounded border border-rose-500 object-contain"/></div><blockquote className="mt-2 max-h-20 overflow-auto rounded-lg bg-[var(--surface-2)] p-2 text-[11px] leading-5" dir="auto">«{evidenceSourcePreview.quote}»</blockquote></section></div>}{insuranceCalcOpen&&<InsuranceCalculator initialValue={values.insuranceIrr||''} onApply={v=>set('insuranceIrr',v)} onClose={()=>setInsuranceCalcOpen(false)}/>}{status&&<div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">{busy&&<Loader2 className="inline ml-2 animate-spin" size={16}/>} {status}</div>}
{registered&&<section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-emerald-600"><Check size={19}/>نسخه ذخیره‌شده اطلاعات گمرکی</div><div className="flex gap-2"><button onClick={copy} className="px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold"><Copy className="inline ml-1" size={16}/>{copied?'کپی شد':'کپی متن'}</button><button onClick={()=>window.print()} className="px-4 py-2.5 rounded-xl border app-border"><Printer className="inline ml-1" size={16}/>پرینت</button></div></div><pre id="customs-copy-view" className="mt-4 whitespace-pre-wrap rounded-xl bg-[var(--surface-2)] p-4 text-sm leading-8 font-sans">{output}</pre></section>}
{shipment&&<ShipmentStageCosts stage="STAGE_2_PRE_DECLARATION" shipmentId={shipment.id} shipment={shipment}/>} 
<section className="flex justify-end">{registered?<Link to={'/operations?tab=declaration&shipmentId='+encodeURIComponent(shipmentId)} className="rounded-xl bg-[var(--primary)] text-white px-6 py-3 font-bold">مرحله ۳ · ثبت اظهار</Link>:<div className="text-xs app-muted rounded-xl border app-border px-4 py-3">ابتدا اطلاعات گمرکی را ذخیره کنید؛ سپس مرحله ۳ فعال می‌شود.</div>}</section>
</div><style>{'@media print{body *{visibility:hidden!important}#customs-copy-view,#customs-copy-view *{visibility:visible!important}#customs-copy-view{position:absolute;inset:0;width:100%;margin:0;padding:24px;background:white;color:black!important;white-space:pre-wrap;font-family:Tahoma,sans-serif;font-size:13pt;line-height:2.2;border:0!important;box-shadow:none!important}}'}</style></main>};
export default PreDeclarationPage;