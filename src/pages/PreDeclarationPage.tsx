import React,{useEffect,useMemo,useRef,useState}from'react';
import{CalendarDays,Calculator,Check,Copy,FileSearch,Loader2,Printer,RotateCcw,Save,Sparkles,ClipboardPaste}from'lucide-react';
import{Link,useSearchParams}from'react-router-dom';
import {parsePreDeclarationDocumentText,toPreDeclarationExtractionRows} from '../lib/preDeclarationLocalExtraction';
import{normalizeRegistrationOrderNumber}from'../lib/registrationOrderLookup';
import{useAuth}from'../context/AuthContext';
import{useAutosavedDraft,formDraftKey}from'../hooks/useAutosavedDraft';
import{FormDraftIndicator}from'../components/FormDraftIndicator';
import {ShipmentStageCosts} from '../features/finance/ShipmentStageCosts';
import { extractDocumentText } from '../lib/documentTextExtraction';
import {parseJalali as parseValidatedJalali,toJalaliDateValue} from '../lib/jalaliDate';
type V=Record<string,string>;
type Shipment={id:string;client_id:string|null;shipping_line:string|null;bill_of_lading_no:string|null;cargo_count:number|null;cargo_count_unit:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;current_status:string;display_name:string|null;customs_office_id?:string|null;case_customs_regime?:string|null;case_id?:string|null;registration_order_id?:string|null;organization_id?:string};type RegistrationOrderShared={id:string|null;order_number:string;order_date:string|null;currency:string|null;bank_name:string|null;bank_branch:string|null;bank_branch_code:string|null;payment_instrument_code:string|null;net_weight_kg:number|null;gross_weight_kg:number|null;value_amount:number|null;client_id?:string|null;is_closed?:boolean;tariff_code?:string|null;legacy_source_count?:number;legacy_conflicts?:string[]};
type CustomsOffice={id:string;organization_id:string|null;code:string;name:string;city:string;is_active:boolean};
const customsRegimes=[['import_definitive','واردات قطعی'],['export_definitive','صادرات قطعی'],['temporary_export','صادرات موقت'],['import_temporary','ورود موقت'],['temporary_processing','ورود موقت برای پردازش'],['re_export','مرجوعی / اعاده به خارج'],['external_transit','ترانزیت خارجی'],['internal_transit','ترانزیت داخلی'],['re_import','ورود مجدد'],['cabotage','کابوتاژ'],['customs_warehouse','ورود به انبار گمرکی'],['free_zone','رویه منطقه آزاد'],['other','سایر رویه‌ها']] as const;
type Doc={id:string;document_name:string;original_file_name:string;storage_path:string;mime_type:string;size_bytes?:number;storage_backend?:string;file_asset_id?:string|null;folder_id?:string|null;extraction_status?:string|null;extraction_error?:string|null;source:'shipment_documents'|'customs_documents'};
const fields:[string,string][]=[['vesselType','نوع کشتی'],['regNumber','شماره ثبت سفارش'],['packageCount','تعداد'],['warehouseReceiptNo','شماره قبض انبار'],['warehouseReceiptDate','تاریخ قبض انبار'],['cargoDescription','شرح کالا'],['originCountry','کشور مبدا'],['transactionCountry','کشور طرف معامله'],['deliveryTerm','شرایط تحویل'],['invoiceAmount','مبلغ کل فاکتور'],['invoiceCurrency','ارز'],['dutyRate','ماخذ حقوق ورودی'],['tariffCode','کد تعرفه کالا'],['netWeight','وزن خالص'],['grossWeight','وزن ناخالص'],['billOfLading','شماره بارنامه'],['sataCode','کد ساتا این محموله'],['insuranceIrr','بیمه (ریال)']];
const blank:V=Object.fromEntries(fields.map(([k])=>[k,'']));
const digits=(s:string)=>s.replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const weightKg=(x:any)=>{const s=digits(String(x??'')).replace(/,/g,'').replace(/٬/g,'').trim();const m=s.match(/(-?\d+(?:\.\d+)?)\s*(MT|M\/T|TONNES?|TON|T|تن|کیلوگرم|کیلو|KG|KGS|G|GRAMS?|گرم)?/i);if(!m)return '';const n=Number(m[1]);if(!Number.isFinite(n))return '';const u=String(m[2]||'').toUpperCase();return String(Math.round(/^(MT|M\/T|TONNES?|TON|T|تن)$/.test(u)?n*1000:/^(G|GRAMS?|گرم)$/.test(u)?n/1000:n))};

const jalaliFormatter=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{year:'numeric',month:'numeric',day:'numeric'});
type JalaliParts={year:number;month:number;day:number};
const jalaliMonths=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const jalaliWeekdays=['ش','ی','د','س','چ','پ','ج'];
const faDigits=(value:string|number)=>String(value).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
const jalaliParts=(date:Date):JalaliParts=>{const p=jalaliFormatter.formatToParts(date);const get=(k:string)=>Number(p.find(x=>x.type===k)?.value||0);return{year:get('year'),month:get('month'),day:get('day')}};
const parseJalali=(value:string):JalaliParts|null=>parseValidatedJalali(value);
const formatJalali=(p:JalaliParts)=>String(p.year)+'/'+String(p.month).padStart(2,'0')+'/'+String(p.day).padStart(2,'0');
const findJalaliMonthStart=(year:number,month:number):Date|null=>{const d=new Date(year+621,2,1,12);for(let i=0;i<370;i++){const p=jalaliParts(d);if(p.year===year&&p.month===month&&p.day===1)return d;d.setDate(d.getDate()+1)}return null};
const normalizeVesselType=(value:any)=>{const s=String(value??'').trim().toLowerCase();if(!s)return'';if(/خارج|foreign|international/.test(s))return'خارجی';if(/ایران|iran|داخلی|national/.test(s))return'ایرانی';return s==='ایرانی'||s==='خارجی'?s:''};

const JalaliDatePicker:React.FC<{value:string;onChange:(value:string)=>void;label:string}> = ({value,onChange,label})=>{
 const initial=parseJalali(value)||jalaliParts(new Date());
 const[open,setOpen]=useState(false);
 const[view,setView]=useState({year:initial.year,month:initial.month});
 useEffect(()=>{if(open){const p=parseJalali(value);if(p)setView({year:p.year,month:p.month})}},[open,value]);
 const days=useMemo(()=>{const first=findJalaliMonthStart(view.year,view.month);if(!first)return[];const offset=(first.getDay()+1)%7;const start=new Date(first.getFullYear(),first.getMonth(),first.getDate()-offset,12);return Array.from({length:42},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i,12))},[view.year,view.month]);
 const selected=parseJalali(value);
 const moveMonth=(delta:number)=>setView(prev=>{let month=prev.month+delta;let year=prev.year;if(month<1){month=12;year--}if(month>12){month=1;year++}return{year,month}});
 return <div className="relative flex min-w-0 gap-2">
  <input aria-label={label} value={faDigits(value)} onChange={e=>onChange(digits(e.target.value).replace(/[-.]/g,'/'))} placeholder="۱۴۰۵/۰۷/۱۸" className="w-full min-w-0 rounded-xl border app-border bg-[var(--surface-2)] p-3"/>
  <button type="button" aria-label={'انتخاب '+label+' از تقویم شمسی'} onClick={()=>setOpen(v=>!v)} className="shrink-0 rounded-xl border app-border bg-[var(--surface-2)] px-3" title="تقویم شمسی"><CalendarDays size={18}/></button>
  {open&&<div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[85vw] rounded-2xl border app-border bg-[var(--surface)] p-3 shadow-2xl" role="dialog" aria-label={'تقویم شمسی '+label}>
   <div className="mb-3 flex items-center justify-between gap-2"><button type="button" onClick={()=>moveMonth(-1)} className="rounded-lg border app-border px-3 py-1.5" aria-label="ماه قبل">‹</button><b className="text-sm">{jalaliMonths[view.month-1]} {faDigits(view.year)}</b><button type="button" onClick={()=>moveMonth(1)} className="rounded-lg border app-border px-3 py-1.5" aria-label="ماه بعد">›</button></div>
   <div className="mb-1 grid grid-cols-7 gap-1">{jalaliWeekdays.map((day,i)=><span key={day+i} className="py-1 text-center text-xs app-muted">{day}</span>)}</div>
   <div className="grid grid-cols-7 gap-1">{days.map(date=>{const p=jalaliParts(date);const current=p.year===view.year&&p.month===view.month;const isSelected=!!selected&&p.year===selected.year&&p.month===selected.month&&p.day===selected.day;const today=date.toDateString()===new Date().toDateString();return <button key={date.toISOString()} type="button" onClick={()=>{onChange(formatJalali(p));setOpen(false)}} className={'min-h-9 rounded-lg text-sm '+(isSelected?'bg-[var(--primary)] text-white font-bold':current?'hover:bg-[var(--surface-2)]':'app-muted opacity-40')+(today&&!isSelected?' border border-[var(--primary)]':'')} aria-pressed={isSelected}>{faDigits(p.day)}</button>})}</div>
   <div className="mt-3 flex justify-between"><button type="button" onClick={()=>{onChange('');setOpen(false)}} className="text-xs app-muted underline">پاک کردن تاریخ</button><button type="button" onClick={()=>{const p=jalaliParts(new Date());onChange(formatJalali(p));setView({year:p.year,month:p.month});setOpen(false)}} className="text-xs font-bold text-[var(--primary)]">امروز</button></div>
  </div>}
 </div>
};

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
const parseSmartPaste=(text:string):V=>{const out:{[k:string]:string}={...blank};const first=text.replace(/\r/g,'').split('\n').find(x=>x.trim())||'';const m=first.match(/^(\d+)\s*(?:رول|roll|عدد|کیسه|تن)?/i);if(m)out.packageCount=digits(m[1]);const map:[keyof V,string][]=[['vesselType','نوع کشتی'],['regNumber','شماره ثبت سفارش'],['regDate','تاریخ صدور ثبت سفارش (شمسی)'],['warehouseReceiptNo','شماره قبض انبار'],['warehouseReceiptDate','تاریخ قبض انبار'],['cargoDescription','شرح کالا'],['originCountry','کشور مبدا'],['transactionCountry','کشور طرف معامله'],['deliveryTerm','شرایط تحویل'],['invoiceAmount','مبلغ کل فاکتور'],['invoiceCurrency','ارز'],['dutyRate','ماخذ حقوق ورودی'],['tariffCode','کد تعرفه کالا'],['netWeight','وزن خالص'],['grossWeight','وزن ناخالص'],['billOfLading','شماره بارنامه'],['sataCode','کد ساتا این محموله'],['insuranceIrr','بیمه (ریال)']];map.forEach(([k,l])=>{const v=line(text,l);if(v)out[k]=v});const issuedDate=line(text,'تاریخ صدور ثبت سفارش (شمسی)')||line(text,'تاریخ صدور ثبت سفارش')||line(text,'تاریخ ثبت سفارش');if(issuedDate)out.regDate=toJalaliDateValue(issuedDate);out.vesselType=normalizeVesselType(out.vesselType);out.netWeight=weightKg(out.netWeight);out.grossWeight=weightKg(out.grossWeight);return out};
export const PreDeclarationPage:React.FC=()=>{
const{user,profile}=useAuth();const[params]=useSearchParams();const shipmentId=params.get('shipmentId')||'';const[shipment,setShipment]=useState<Shipment|null>(null);const[registrationOrder,setRegistrationOrder]=useState<RegistrationOrderShared|null>(null);const[clientName,setClientName]=useState('');const[offices,setOffices]=useState<CustomsOffice[]>([]);const[customsOfficeId,setCustomsOfficeId]=useState('');const[customsRegime,setCustomsRegime]=useState('');const[docs,setDocs]=useState<Doc[]>([]);const[values,setValues]=useState<V>(blank);const[extracted,setExtracted]=useState<V>(blank);const[bankResolving,setBankResolving]=useState(false);const[bankResolutionStatus,setBankResolutionStatus]=useState('');const resolutionRequestRef=useRef(0);const[needed,setNeeded]=useState('');const[paste,setPaste]=useState('');const[busy,setBusy]=useState(false);const[status,setStatus]=useState('');const[copied,setCopied]=useState(false);const[registered,setRegistered]=useState(false);const[insuranceCalcOpen,setInsuranceCalcOpen]=useState(false);
const formDraft=useAutosavedDraft(
 formDraftKey(user?.id,`pre-declaration:${shipmentId}`,profile?.organization_id),
 {values,paste,needed,customsOfficeId,customsRegime},
 (draft:{values?:V;paste?:string;needed?:string;customsOfficeId?:string;customsRegime?:string})=>{
  if(draft.values)setValues({...blank,...draft.values});
  setPaste(draft.paste||'');
  setNeeded(draft.needed||'');
  if(typeof draft.customsOfficeId==='string')setCustomsOfficeId(draft.customsOfficeId);
  if(typeof draft.customsRegime==='string')setCustomsRegime(draft.customsRegime);
  setRegistered(false);
 },
);
const load=async()=>{if(!shipmentId){setStatus('شناسه محموله وجود ندارد. این مرحله فقط از مرحله ۱ فراخوانی می‌شود.');return}setBusy(true);setStatus('در حال دریافت اطلاعات از Cloudflare D1…');try{const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{credentials:'same-origin',cache:'no-store'});const payload=await response.json().catch(()=>({}));if(!response.ok||!payload.ok)throw new Error(payload.error||'دریافت اطلاعات مرحله ۲ از Cloudflare D1 ناموفق بود.');const s=payload.shipment as Shipment;const saved=payload.saved as any;const linkedOrder=payload.registrationOrder as RegistrationOrderShared|null;setShipment(s);setRegistrationOrder(linkedOrder);setClientName(payload.clientName||'');setOffices((payload.offices||[]) as CustomsOffice[]);const documents=(payload.documents||[]) as Doc[];setDocs(documents);const pendingArchiveCount=documents.filter(document=>!document.file_asset_id).length;const preserveLocalDraft=formDraft.hasDraftRef.current||['saving','saved','restored'].includes(formDraft.statusRef.current);if(saved&&!preserveLocalDraft){formDraft.clearDraft();setCustomsOfficeId(String(saved.customs_office_id||s.customs_office_id||''));setCustomsRegime(String(saved.customs_regime||s.case_customs_regime||''));setValues({vesselType:normalizeVesselType(saved.vessel_type),regNumber:linkedOrder?.order_number||saved.registration_order_no||'',regDate:toJalaliDateValue(saved.registration_order_date_shamsi||linkedOrder?.order_date),packageCount:saved.package_count==null?'':String(saved.package_count),warehouseReceiptNo:saved.warehouse_receipt_no||'',warehouseReceiptDate:saved.warehouse_receipt_date_shamsi||'',cargoDescription:saved.cargo_description||'',originCountry:saved.origin_country||'',transactionCountry:saved.transaction_country||'',deliveryTerm:saved.delivery_term||'',invoiceAmount:saved.invoice_amount==null?'':String(saved.invoice_amount),invoiceCurrency:saved.invoice_currency||linkedOrder?.currency||'',sataCode:saved.sata_code||'',dutyRate:saved.duty_rate==null?'':String(saved.duty_rate),tariffCode:saved.tariff_code||linkedOrder?.tariff_code||'',netWeight:saved.net_weight_kg==null?'':String(saved.net_weight_kg),grossWeight:saved.gross_weight_kg==null?'':String(saved.gross_weight_kg),billOfLading:saved.bill_of_lading||s.bill_of_lading_no||'',insuranceIrr:saved.insurance_irr==null?'':String(saved.insurance_irr)});setNeeded(saved.required_documents||'');setRegistered(true)}else if(!preserveLocalDraft){formDraft.clearDraft();setCustomsOfficeId(String(s.customs_office_id||''));setCustomsRegime(String(s.case_customs_regime||''));setValues(v=>({...v,regNumber:linkedOrder?.order_number||v.regNumber||'',regDate:toJalaliDateValue(linkedOrder?.order_date)||v.regDate||'',invoiceCurrency:linkedOrder?.currency||v.invoiceCurrency||'',tariffCode:linkedOrder?.tariff_code||v.tariffCode||'',packageCount:s.cargo_count==null?'':String(Math.round(s.cargo_count)),netWeight:s.net_weight_kg==null?'':weightKg(s.net_weight_kg),grossWeight:s.gross_weight_kg==null?'':weightKg(s.gross_weight_kg),billOfLading:s.bill_of_lading_no||''}));setRegistered(false)}setValues(previous=>({...previous,billOfLading:previous.billOfLading||s.bill_of_lading_no||'',regDate:toJalaliDateValue(previous.regDate||saved?.registration_order_date_shamsi||linkedOrder?.order_date)}));setStatus('اطلاعات محموله، اسناد، گمرک و ثبت سفارش از D1 دریافت شد.'+(pendingArchiveCount?' · '+pendingArchiveCount.toLocaleString('fa-IR')+' سند هنوز نسخه تلگرامی قابل‌دریافت ندارد.':''))}catch(e:any){setStatus(e?.message||'دریافت اطلاعات ناموفق بود')}finally{setBusy(false)}};
useEffect(()=>{void load()},[shipmentId]);
const set=(k:string,v:string)=>{setRegistered(false);setValues(p=>({...p,[k]:k==='netWeight'||k==='grossWeight'?weightKg(v):k==='vesselType'?normalizeVesselType(v):v}))};

const resolveRegistrationOrderByNumber=async(rawValue:string,requestId:number)=>{const number=normalizeRegistrationOrderNumber(rawValue);if(!number||!profile?.organization_id)return;setBankResolving(true);setBankResolutionStatus('در حال جست‌وجوی ثبت سفارش در Cloudflare D1…');try{const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'?registrationOrderNo='+encodeURIComponent(number),{credentials:'same-origin',cache:'no-store'});const payload=await response.json().catch(()=>({}));if(!response.ok||!payload.ok)throw new Error(payload.error||'بازیابی ثبت سفارش از D1 ناموفق بود.');if(requestId!==resolutionRequestRef.current)return;const order=payload.registrationOrder as RegistrationOrderShared|null;if(order){if(order.client_id&&shipment?.client_id&&order.client_id!==shipment.client_id){setRegistrationOrder(null);setBankResolutionStatus('این ثبت سفارش متعلق به صاحب کالای دیگری است؛ به این محموله متصل نشد.')}else{setRegistrationOrder(order);setValues(previous=>({...previous,regDate:toJalaliDateValue(order.order_date)}));const historyCount=Number(order.legacy_source_count||0);const conflicts=order.legacy_conflicts||[];setBankResolutionStatus(!order.id&&historyCount?'رکورد مادر ثبت سفارش پیدا نشد؛ اطلاعات بانکی از '+historyCount.toLocaleString('fa-IR')+' سند قبلی بازیابی شد.'+(conflicts.length?' اختلاف در '+conflicts.join('، ')+' وجود داشت؛ مقدار پرتکرارتر انتخاب شد.':''):historyCount?'ثبت سفارش بازیابی شد؛ اطلاعات بانکی با بررسی '+historyCount.toLocaleString('fa-IR')+' سند قبلی تکمیل شد.'+(conflicts.length?' اختلاف در '+conflicts.join('، ')+' وجود داشت؛ مقدار پرتکرارتر انتخاب شد.':''):'ثبت سفارش و اطلاعات بانکی از Cloudflare D1 بازیابی شد.')}}else{setRegistrationOrder(null);setBankResolutionStatus('ثبت سفارش با این شماره در D1 پیدا نشد؛ ابتدا آن را در مدیریت ثبت سفارش‌ها ثبت کنید.')}}catch(error:any){if(requestId===resolutionRequestRef.current)setBankResolutionStatus(error?.message||'بازیابی ثبت سفارش ناموفق بود.')}finally{if(requestId===resolutionRequestRef.current)setBankResolving(false)}};
useEffect(()=>{
 const requestId=++resolutionRequestRef.current;
 const number=normalizeRegistrationOrderNumber(values.regNumber||'');
 if(!number){
  setBankResolving(false);
  setBankResolutionStatus('');
  if(!values.regNumber)setRegistrationOrder(null);
  return;
 }
 if(number.length<4){
  setBankResolving(false);
  setRegistrationOrder(null);
  setBankResolutionStatus('برای بازیابی خودکار، شماره ثبت سفارش را کامل وارد کنید.');
  return;
 }
 const currentNumber=registrationOrder?.order_number?normalizeRegistrationOrderNumber(registrationOrder.order_number):'';
 if(currentNumber!==number)setRegistrationOrder(null);
 let active=true;
 const timer=window.setTimeout(()=>{if(active)void resolveRegistrationOrderByNumber(values.regNumber,requestId)},300);
 return()=>{active=false;window.clearTimeout(timer);if(resolutionRequestRef.current===requestId)resolutionRequestRef.current++};
},[values.regNumber,shipmentId,profile?.organization_id,shipment?.client_id,shipment?.registration_order_id]);

const updateDocumentExtractionState=(documentId:string,status:string,error:string|null=null)=>{
 setDocs(previous=>previous.map(document=>document.id===documentId?{...document,extraction_status:status,extraction_error:error}:document));
};
const extractDocuments=async(selectedDocuments:Doc[])=>{
 if(!shipmentId){setStatus('از مرحله ۱ یک محموله را انتخاب کنید.');return}
 if(!selectedDocuments.length){setStatus('برای این محموله سندی ثبت نشده است.');return}
 const processDocs=selectedDocuments.filter(document=>Boolean(document.file_asset_id));
 if(!processDocs.length){setStatus('برای این سند هنوز نسخهٔ قابل‌دریافت در آرشیو تلگرام وجود ندارد. ابتدا آرشیو فایل را تکمیل کنید.');return}
 if(!profile?.organization_id){setStatus('سازمان کاربر مشخص نیست.');return}
 setBusy(true);
 setRegistered(false);
 setStatus('در حال آماده‌سازی '+processDocs.length.toLocaleString('fa-IR')+' سند برای استخراج محلی…');
 const usable=(value:any)=>{const text=String(value??'').trim();return!!text&&!/^x{2,}$/i.test(text)&&text!=='—'&&text!=='-'};
 const results:Array<{name:string;data:V}>=[];
 const failures:string[]=[];
 for(let index=0;index<processDocs.length;index++){
  const document=processDocs[index];
  const documentName=document.original_file_name||document.document_name||'سند';
  try{
   updateDocumentExtractionState(document.id,'processing',null);
   const endpoint='/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions';
   const processingResponse=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:document.id,status:'processing'})});
   const processingBody=await processingResponse.json().catch(()=>({}));
   if(!processingResponse.ok||!processingBody.ok)throw new Error(processingBody.error||'ثبت وضعیت استخراج سند در D1 ناموفق بود.');

   setStatus('در حال دریافت سند '+(index+1).toLocaleString('fa-IR')+' از '+processDocs.length.toLocaleString('fa-IR')+': '+documentName);
   const fileResponse=await fetch('/api/files/'+encodeURIComponent(document.file_asset_id||'')+'/download',{credentials:'same-origin',cache:'no-store'});
   if(!fileResponse.ok){
    const detail=await fileResponse.json().catch(()=>({}));
    const code=String(detail.error||'');
    const messages:Record<string,string>={
     UNAUTHENTICATED:'نشست ورود منقضی شده است؛ دوباره وارد سایت شوید.',
     FILE_NOT_FOUND:'فایل در آرشیو تلگرام پیدا نشد؛ شناسه فایل را در فایل‌منیجر بررسی کنید.',
     FILE_CONNECTION_MISSING:'اتصال آرشیو تلگرام برای این فایل مشخص نیست.',
     FILE_CONNECTION_UNAVAILABLE:'اتصال تلگرام غیرفعال یا در دسترس نیست.',
     TELEGRAM_NOT_CONFIGURED:'دسترسی ربات تلگرام روی Worker تنظیم نشده است.',
     TELEGRAM_FILE_ID_MISSING:'شناسه فایل تلگرام در مشخصات آرشیو وجود ندارد.',
     TELEGRAM_LOOKUP_UNAVAILABLE:'ارتباط Worker با Telegram برای پیدا کردن فایل برقرار نشد.',
     TELEGRAM_LOOKUP_FAILED:'تلگرام درخواست پیدا کردن فایل را نپذیرفت.',
     TELEGRAM_FILE_NOT_AVAILABLE:'تلگرام نسخه قابل‌دریافت این فایل را برنگرداند.',
     TELEGRAM_DOWNLOAD_UNAVAILABLE:'دریافت فایل از تلگرام قطع شد؛ دوباره تلاش کنید.',
     TELEGRAM_DOWNLOAD_FAILED:'تلگرام دریافت محتوای فایل را ناموفق برگرداند.',
     TELEGRAM_DOWNLOAD_LIMIT_EXCEEDED:'حجم فایل از سقف دریافت تلگرام بیشتر است.',
    };
    throw new Error(messages[code]||('دریافت فایل از آرشیو Cloudflare/Telegram ناموفق بود (HTTP '+fileResponse.status+(code?' · '+code:'')+').'));
   }
   const blob=await fileResponse.blob();
   if(!blob.size)throw new Error('فایل دریافتی خالی است.');
   if(blob.size>20*1024*1024)throw new Error('حجم سند برای استخراج محلی بیش از ۲۰ مگابایت است.');
   const file=new File([blob],documentName,{type:blob.type||document.mime_type||'application/pdf'});

   setStatus('در حال خواندن متن سند '+documentName+'…');
   let documentText=await extractDocumentText(file,setStatus);
   let parsed=parsePreDeclarationDocumentText(documentText) as V;
   if(!Object.values(parsed).some(usable)&&(/\.pdf$/i.test(documentName)||file.type==='application/pdf')){
    setStatus('لایه متنی PDF فیلد گمرکی نداشت؛ OCR تصویری تمام صفحات سند '+documentName+' را هم اجرا می‌کند…');
    documentText=await extractDocumentText(file,setStatus,{forceOcr:true});
    parsed=parsePreDeclarationDocumentText(documentText) as V;
   }
   if(!Object.values(parsed).some(usable))throw new Error('متن سند خوانده شد، اما هیچ‌یک از فیلدهای گمرکی قابل‌شناسایی نبود. تصویر واضح‌تر یا PDF اصلی را بارگذاری کنید.');

   const rows=toPreDeclarationExtractionRows(parsed).map(row=>({...row,label:fields.find(([key])=>key===row.key)?.[1]||row.key}));
   const saveResponse=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:document.id,status:'completed',fields:rows,result:parsed})});
   const saveBody=await saveResponse.json().catch(()=>({}));
   if(!saveResponse.ok||!saveBody.ok)throw new Error(saveBody.error||'ذخیره نتایج استخراج در D1 ناموفق بود.');
   updateDocumentExtractionState(document.id,'completed',null);
   results.push({name:documentName,data:parsed});
  }catch(error){
   const message=error instanceof Error?error.message:String(error);
   failures.push(documentName+': '+message);
   updateDocumentExtractionState(document.id,'failed',message);
   await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId:document.id,status:'failed',error:message.slice(0,1000)})}).catch(()=>undefined);
  }
 }
 if(!results.length){
  setStatus('استخراج از هیچ‌کدام از '+processDocs.length.toLocaleString('fa-IR')+' سند موفق نشد. '+failures.slice(0,4).join(' | '));
  setBusy(false);
  return;
 }
 const incoming:V={...blank};
 for(const result of results)fields.forEach(([key])=>{if(!usable(incoming[key])&&usable(result.data?.[key]))incoming[key]=String(result.data[key]).trim()});
 incoming.netWeight=weightKg(incoming.netWeight);
 incoming.grossWeight=weightKg(incoming.grossWeight);
 incoming.vesselType=normalizeVesselType(incoming.vesselType);
 if(!incoming.packageCount&&shipment?.cargo_count!=null)incoming.packageCount=String(Math.round(shipment.cargo_count));
 if(!incoming.netWeight&&shipment?.net_weight_kg!=null)incoming.netWeight=weightKg(shipment.net_weight_kg);
 if(!incoming.grossWeight&&shipment?.gross_weight_kg!=null)incoming.grossWeight=weightKg(shipment.gross_weight_kg);
 if(!incoming.billOfLading&&shipment?.bill_of_lading_no)incoming.billOfLading=shipment.bill_of_lading_no;
 if(!incoming.regDate&&registrationOrder?.order_date)incoming.regDate=toJalaliDateValue(registrationOrder.order_date);
 const merged:V={...values};
 fields.forEach(([key])=>{if(usable(incoming[key])&&!usable(merged[key]))merged[key]=incoming[key]});
 setValues(merged);
 setExtracted(incoming);
 const conflicts=fields.filter(([key])=>new Set(results.map(result=>String(result.data?.[key]||'').trim()).filter(usable)).size>1);
 setStatus(results.length.toLocaleString('fa-IR')+' سند از '+processDocs.length.toLocaleString('fa-IR')+' سند استخراج شد و نتایج در D1 ذخیره شد.'+(conflicts.length?' · '+conflicts.length.toLocaleString('fa-IR')+' مورد دارای مقادیر متفاوت است؛ لطفاً تطبیق دهید.':'')+(selectedDocuments.length>processDocs.length?' · '+(selectedDocuments.length-processDocs.length).toLocaleString('fa-IR')+' سند به‌دلیل نداشتن نسخهٔ آرشیوی کنار گذاشته شد.':'')+(failures.length?' · خطاهای باقی‌مانده: '+failures.slice(0,3).join('؛ '):''));
 setBusy(false);
};
const extractAll=()=>void extractDocuments(docs);
const applyPaste=()=>{const parsed=parseSmartPaste(paste);const next={...values};Object.entries(parsed).forEach(([k,v])=>{if(v)next[k]=v});setValues(next);setExtracted(parsed);setRegistered(false);setStatus('Smart Paste اعمال شد؛ اطلاعات را کنترل و سپس ذخیره کنید.')};
const output=useMemo(()=>{const v=(k:string)=>values[k]||'—';return 'نوع کشتی: '+v('vesselType')+'\n\nشماره ثبت سفارش: '+(registrationOrder?.order_number||v('regNumber'))+'\nتاریخ صدور ثبت سفارش (شمسی): '+v('regDate')+'\n\nتعداد: '+v('packageCount')+'\nشماره قبض انبار: '+v('warehouseReceiptNo')+'\nتاریخ قبض انبار: '+v('warehouseReceiptDate')+'\n\nشرح کالا: '+v('cargoDescription')+'\nکشور مبدا: '+v('originCountry')+'\nکشور طرف معامله: '+v('transactionCountry')+'\nشرایط تحویل: '+v('deliveryTerm')+'\nمبلغ کل فاکتور این محموله: '+v('invoiceAmount')+'\nارز: '+v('invoiceCurrency')+'\n\nاطلاعات بانکی مشترک ثبت سفارش:\nکد شعبه: '+(registrationOrder?.bank_branch_code||'—')+'\nنام بانک: '+(registrationOrder?.bank_name||'—')+'\nشعبه: '+(registrationOrder?.bank_branch||'—')+'\nکد ابزار پرداخت / اعتبار اسنادی: '+(registrationOrder?.payment_instrument_code||'—')+'\n\nماخذ حقوق ورودی: '+v('dutyRate')+'\nکد تعرفه کالا: '+v('tariffCode')+'\nوزن خالص این محموله: '+v('netWeight')+' کیلوگرم\nوزن ناخالص این محموله: '+v('grossWeight')+' کیلوگرم\nشماره بارنامه: '+v('billOfLading')+'\nکد ساتا این محموله: '+v('sataCode')+'\nبیمه (ریال): '+v('insuranceIrr')+'\n\nاطلاعات مورد نیاز: '+(needed||'—')},[values,needed,registrationOrder]);
const save=async()=>{if(!shipmentId)return setStatus('شناسه محموله وجود ندارد.');if(!customsOfficeId)return setStatus('گمرک محل اظهار را انتخاب کنید؛ هر محموله باید گمرک مشخص داشته باشد.');if(!customsRegime)return setStatus('رویه گمرکی را انتخاب کنید؛ اطلاعات قبل اظهار بدون رویه ذخیره نمی‌شود.');if(!profile?.organization_id)return setStatus('سازمان کاربر مشخص نیست.');setBusy(true);setStatus('در حال ذخیره دائمی اطلاعات در Cloudflare D1...');try{const response=await fetch('/api/pre-declaration/'+encodeURIComponent(shipmentId),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({customsOfficeId,customsRegime,values,needed,sourceMethod:paste.trim()?'smart-paste':'manual',sourceText:paste.trim()||null})});const result=await response.json().catch(()=>({}));if(!response.ok||!result.ok)throw new Error(result.error||'ذخیره اطلاعات گمرکی در D1 ناموفق بود.');formDraft.clearDraft();setRegistered(true);setStatus('اطلاعات گمرکی در Cloudflare D1 ذخیره شد؛ این مرحله دیگر از Supabase استفاده نمی‌کند.')}catch(e:any){setStatus(e?.message||'ذخیره اطلاعات گمرکی ناموفق بود')}finally{setBusy(false)}};
const copy=async()=>{try{await navigator.clipboard.writeText(output);setCopied(true);setTimeout(()=>setCopied(false),1800)}catch{setStatus('کپی متن در این مرورگر انجام نشد.')}};
const reset=()=>{formDraft.clearDraft(true,{values:{...blank},paste:'',needed:'',customsOfficeId:'',customsRegime:''});setCustomsOfficeId('');setCustomsRegime('');setValues({...blank});setExtracted({...blank});setNeeded('');setPaste('');setRegistered(false);setStatus('')};
return <main dir="rtl" className="native-workflow-screen min-h-screen p-4 sm:p-6 lg:p-8" style={{background:'var(--bg)',color:'var(--text)'}}><div className="max-w-6xl mx-auto space-y-5">
<header className="flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs app-muted">مرحله ۲</div><h1 className="text-2xl font-black">ورود اطلاعات قبض انبار</h1><p className="text-xs app-muted mt-1">{shipment?.display_name||'محموله'} · صاحب کالا: {clientName||'—'} · گمرک: {offices.find(o=>o.id===customsOfficeId)?.name||'تعیین نشده'} · رویه: {customsRegimes.find(x=>x[0]===customsRegime)?.[1]||'تعیین نشده'} · اطلاعات از اسناد همین محموله استخراج می‌شود.</p><div className="mt-2"><FormDraftIndicator status={formDraft.status} onSave={formDraft.saveDraftNow}/></div></div><div className="flex gap-2"><Link to={'/documents?shipmentId='+encodeURIComponent(shipmentId)} className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold"><FileSearch className="inline ml-1" size={16}/>اسناد محموله</Link><Link to="/operations" className="px-4 py-2 rounded-xl border app-border">شروع عملیات</Link></div></header>
<section className="rounded-2xl border app-border bg-[var(--surface)] p-5">
 <div className="flex flex-wrap gap-2 items-end">
  <div className="flex-1"><div className="text-xs app-muted mb-1">محموله انتخاب‌شده از مرحله ۱</div><div className="rounded-xl bg-[var(--surface-2)] p-3 font-bold">{shipment?.display_name||shipmentId||'—'}</div></div>
  <button disabled={busy||!docs.some(document=>Boolean(document.file_asset_id))} onClick={()=>void extractAll()} className="rounded-xl bg-[var(--primary)] text-white px-5 py-3 font-bold"><Sparkles className="inline ml-1" size={17}/>استخراج از همه اسناد</button>
 </div>
 <div className="text-xs app-muted mt-2">تعداد اسناد: {docs.length} · دارای آرشیو: {docs.filter(document=>Boolean(document.file_asset_id)).length} · استخراج‌شده: {docs.filter(document=>document.extraction_status==='completed').length} · ناموفق: {docs.filter(document=>document.extraction_status==='failed').length}</div>
 <p className="mt-2 text-xs app-muted">استخراج متن و OCR روی دستگاه شما انجام می‌شود. برای بار اول، اتصال اینترنت را روشن نگه دارید و تا پایان پردازش از صفحه خارج نشوید.</p>
 {docs.length>0&&<div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
  {docs.map(document=><div key={document.id} className="flex flex-wrap items-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] p-3">
   <div className="min-w-0 flex-1">
    <div className="break-all text-sm font-bold">{document.document_name||document.original_file_name}</div>
    <div className="mt-1 text-[11px] app-muted">
     {document.file_asset_id?'آرشیو تلگرام آماده است':'نسخهٔ آرشیوی در دسترس نیست'}
     {' · '}
     {document.extraction_status==='completed'?'استخراج انجام شده':document.extraction_status==='processing'?'در حال استخراج…':document.extraction_status==='failed'?'استخراج ناموفق؛ قابل تلاش دوباره':'در انتظار استخراج'}
    </div>
    {document.extraction_error&&<div className="mt-1 break-words text-[11px] text-red-600">{document.extraction_error}</div>}
   </div>
   <button type="button" disabled={busy||!document.file_asset_id} onClick={()=>void extractDocuments([document])} className="shrink-0 rounded-lg border app-border px-3 py-2 text-xs font-bold disabled:opacity-40">
    <FileSearch className="ml-1 inline" size={14}/>{document.extraction_status==='failed'?'تلاش دوباره':'استخراج این سند'}
   </button>
  </div>)}
 </div>}
</section>
<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><div className="flex items-center gap-2 mb-2"><ClipboardPaste size={18}/><b>Smart Paste</b></div><textarea value={paste} onChange={e=>setPaste(e.target.value)} placeholder="متن اطلاعات گمرکی را اینجا Paste کنید..." className="w-full min-h-48 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/><div className="flex justify-end mt-2"><button disabled={!paste.trim()} onClick={applyPaste} className="rounded-xl border app-border px-5 py-2.5 font-bold">اعمال Smart Paste</button></div></section>
<section className="rounded-2xl border app-border bg-[var(--surface)] p-5"><h2 className="font-black text-lg mb-4">محل اظهار و رویه گمرکی</h2><div className="grid sm:grid-cols-2 gap-3 mb-5"><label className="text-xs app-muted"><span className="block mb-1.5">گمرک محل اظهار *</span><select value={customsOfficeId} onChange={e=>setCustomsOfficeId(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="">انتخاب گمرک</option>{offices.filter(o=>o.is_active||o.id===customsOfficeId).map(o=><option key={o.id} value={o.id}>{o.code} · {o.name} — {o.city}{!o.is_active?' (غیرفعال؛ فقط برای سابقه)':''}</option>)}</select><span className="block mt-1">گمرکی که اظهارنامه در آن ثبت می‌شود.</span></label><label className="text-xs app-muted"><span className="block mb-1.5">رویه گمرکی *</span><select value={customsRegime} onChange={e=>setCustomsRegime(e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="">انتخاب رویه</option>{customsRegimes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><span className="block mt-1">رویه برای محموله ذخیره می‌شود و به اظهارنامه منتقل خواهد شد.</span></label></div><section className="mb-5 rounded-xl border app-border bg-[var(--surface-2)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-black">اطلاعات بانکی مشترک ثبت سفارش</h3><p className="mt-1 text-xs app-muted">با وارد کردن شماره ثبت سفارش، اطلاعات بانک، شعبه، کد شعبه و اعتبار اسنادی از ثبت سفارش مادر یا اسناد قبلی همین شماره به‌صورت خودکار بازیابی می‌شوند.</p></div><Link to="/registration-orders" className="rounded-xl border app-border px-3 py-2 text-xs font-bold">مدیریت ثبت سفارش‌ها</Link></div>{bankResolving&&<div className="mt-3 text-xs app-muted">در حال بازیابی مشخصات بانک و اعتبار اسنادی…</div>}{bankResolutionStatus&&<div className={`mt-3 text-xs ${bankResolutionStatus.includes('اختلاف')?'text-amber-600':'app-muted'}`}>{bankResolutionStatus}</div>}{registrationOrder?<div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm"><div>ثبت سفارش: <b dir="ltr">{registrationOrder.order_number}</b></div><div>بانک: <b>{registrationOrder.bank_name||'ثبت نشده'}</b></div><div>شعبه / کد: <b>{registrationOrder.bank_branch||'—'} · {registrationOrder.bank_branch_code||'—'}</b></div><div>کد ابزار پرداخت / LC: <b dir="ltr">{registrationOrder.payment_instrument_code||'ثبت نشده'}</b></div></div>:<div className="mt-3 text-xs text-amber-600">این محموله هنوز به ثبت سفارش مادر متصل نشده یا ثبت سفارش آن تعریف نشده است؛ از بخش مدیریت ثبت سفارش‌ها اطلاعات را ثبت و در مرحله شروع عملیات به محموله متصل کنید.</div>}</section><h2 className="font-black text-lg mb-4">اطلاعات قبض انبار و پیش‌اظهار</h2><div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">{fields.map(([k,l])=><label key={k} className="text-xs app-muted"><span className="block mb-1">{l}</span>{k==='vesselType'?<select value={normalizeVesselType(values[k])} onChange={e=>set(k,e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"><option value="">انتخاب کنید</option><option value="ایرانی">ایرانی</option><option value="خارجی">خارجی</option></select>:k==='regDate'||k==='warehouseReceiptDate'?<JalaliDatePicker value={values[k]||''} onChange={v=>set(k,v)} label={l}/>:k==='sataCode'?<><input value={values[k]||''} onChange={e=>set(k,e.target.value)} placeholder="در صورت دریافت، کد ساتای همین محموله را وارد کنید" className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/><span className="mt-1 block text-[10px]">تا مراحل پیش از خروج قابل خالی ماندن است؛ کد ساتا برای هر محموله جداگانه ثبت می‌شود.</span></>:k==='insuranceIrr'?<div className="flex gap-2"><input inputMode="numeric" value={faDigits(values[k]||'')} onChange={e=>set(k,digits(e.target.value))} className="w-full min-w-0 rounded-xl border app-border bg-[var(--surface-2)] p-3"/><button type="button" aria-label="ماشین‌حساب مبلغ بیمه" title="ماشین‌حساب مبلغ بیمه" onClick={()=>setInsuranceCalcOpen(true)} className="shrink-0 rounded-xl border app-border bg-[var(--surface-2)] px-3"><Calculator size={18}/></button></div>:<input value={values[k]||''} onChange={e=>set(k,e.target.value)} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/>}{extracted[k]&&extracted[k]!==values[k]&&<span className="block mt-1 text-[10px] text-blue-500">خوانش: {extracted[k]}</span>}</label>)}<label className="md:col-span-2 lg:col-span-3 text-xs app-muted"><span className="block mb-1">اطلاعات مورد نیاز</span><input value={needed} onChange={e=>{setRegistered(false);setNeeded(e.target.value)}} className="w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/></label></div><div className="flex flex-wrap gap-2 mt-5 pt-4 border-t app-border"><button onClick={reset} className="px-4 py-2.5 rounded-xl border app-border"><RotateCcw className="inline ml-1" size={16}/>پاک کردن فرم</button><button disabled={busy||!shipmentId} onClick={()=>void save()} className="px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold"><Save className="inline ml-1" size={17}/>{busy?'در حال ذخیره...':'ذخیره اطلاعات گمرکی'}</button></div></section>
{insuranceCalcOpen&&<InsuranceCalculator initialValue={values.insuranceIrr||''} onApply={v=>set('insuranceIrr',v)} onClose={()=>setInsuranceCalcOpen(false)}/>}{status&&<div className="rounded-xl border app-border bg-[var(--surface)] p-3 text-sm">{busy&&<Loader2 className="inline ml-2 animate-spin" size={16}/>} {status}</div>}
{registered&&<section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-emerald-600"><Check size={19}/>نسخه ذخیره‌شده اطلاعات گمرکی</div><div className="flex gap-2"><button onClick={copy} className="px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white font-bold"><Copy className="inline ml-1" size={16}/>{copied?'کپی شد':'کپی متن'}</button><button onClick={()=>window.print()} className="px-4 py-2.5 rounded-xl border app-border"><Printer className="inline ml-1" size={16}/>پرینت</button></div></div><pre id="customs-copy-view" className="mt-4 whitespace-pre-wrap rounded-xl bg-[var(--surface-2)] p-4 text-sm leading-8 font-sans">{output}</pre></section>}
{shipment&&<ShipmentStageCosts stage="STAGE_2_PRE_DECLARATION" shipmentId={shipment.id} shipment={shipment}/>} 
<section className="flex justify-end">{registered?<Link to={'/operations?tab=declaration&shipmentId='+encodeURIComponent(shipmentId)} className="rounded-xl bg-[var(--primary)] text-white px-6 py-3 font-bold">مرحله ۳ · ثبت اظهار</Link>:<div className="text-xs app-muted rounded-xl border app-border px-4 py-3">ابتدا اطلاعات گمرکی را ذخیره کنید؛ سپس مرحله ۳ فعال می‌شود.</div>}</section>
</div><style>{'@media print{body *{visibility:hidden!important}#customs-copy-view,#customs-copy-view *{visibility:visible!important}#customs-copy-view{position:absolute;inset:0;width:100%;margin:0;padding:24px;background:white;color:black!important;white-space:pre-wrap;font-family:Tahoma,sans-serif;font-size:13pt;line-height:2.2;border:0!important;box-shadow:none!important}}'}</style></main>};
export default PreDeclarationPage;