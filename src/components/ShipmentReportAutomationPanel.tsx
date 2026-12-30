import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {CheckCircle2,ChevronDown,ChevronUp,Clock3,RefreshCw,Send,Trash2} from 'lucide-react';

type ReportType='one_shipment'|'company_active'|'company_today'|'today_activity'|'all_active'|'company_overview'|'milestone_board';
type Phase='pre'|'customs'|'exit'|'finance';
type Status='done'|'progress'|'pending'|'blocker';
type Destination={id:string;display_name:string|null;external_chat_id:string;platform:string;connection_name:string};
type Company={id:string;name:string;shipment_count:number};
type Schedule={id:string;messenger_chat_id:string;title:string;report_type:ReportType;client_id:string|null;shipment_id:string|null;send_time:string;enabled:number|boolean;destination_name:string|null;platform:string;options_json:string;client_name:string|null;shipment_name:string|null;bill_of_lading_no:string|null};
type ReportItemOption={key:string;title:string;phase:Phase;category:Status;group?:string};
type DigestShipment={items?:ReportItemOption[];shipment?:Record<string,unknown>;milestones?:Record<string,boolean>;lastActivityAt?:string|null};
type Digest={title:string;reportDate:string;scopeLabel:string;companies:Array<{id:string|null;name:string;shipments:DigestShipment[]}>;totals:Record<string,number>;options?:Record<string,unknown>};
type ReportFields=Record<string,boolean>;
const types:Array<{value:ReportType;label:string;description:string}>=[
 {value:'one_shipment',label:'یک محموله',description:'گزارش کامل و مرحله‌ای یک محموله'},
 {value:'company_active',label:'محموله‌های فعال یک شرکت',description:'فهرست محموله‌های فعال یک صاحب کالا'},
 {value:'company_today',label:'فعالیت امروز یک شرکت',description:'فقط محموله‌هایی که امروز تغییر یا فعالیت داشته‌اند'},
 {value:'today_activity',label:'فعالیت امروز همه شرکت‌ها',description:'گزارش فعالیت امروز به تفکیک صاحب کالا'},
 {value:'all_active',label:'همه محموله‌های فعال',description:'تمام محموله‌های غیرلغوشده، گروه‌بندی‌شده برای هر شرکت'},
 {value:'company_overview',label:'فهرست شرکت‌ها و محموله‌ها',description:'وضعیت کلی شرکت‌ها و تعداد محموله‌های هر شرکت'},
 {value:'milestone_board',label:'گزارش مراحل',description:'اظهار شد، پروانه شد، درب خروج و تسویه مالی'},
];
const phaseOptions:Array<{value:Phase;label:string}>=[
 {value:'pre',label:'قبل از اظهار'},
 {value:'customs',label:'تشریفات گمرکی'},
 {value:'exit',label:'درب خروج'},
 {value:'finance',label:'تسویه مالی'},
];
const statusFields:Array<{key:Status;field:string;label:string;icon:string}>=[
 {key:'done',field:'completed',label:'انجام شده',icon:'✅'},
 {key:'progress',field:'inProgress',label:'در حال انجام',icon:'🔄'},
 {key:'pending',field:'pending',label:'در انتظار اقدام',icon:'⏳'},
 {key:'blocker',field:'blockers',label:'موانع / نیازمند پیگیری',icon:'⚠️'},
];
const reportFieldOptions:Array<{key:string;label:string}>=[
 {key:'company',label:'نام شرکت / صاحب کالا'},
 {key:'date',label:'تاریخ گزارش'},
 {key:'document',label:'نام محموله'},
 {key:'bl',label:'شماره بارنامه'},
 {key:'cottage',label:'شماره و تاریخ کوتاژ'},
 {key:'path',label:'مسیر گمرکی'},
 {key:'inspector',label:'شماره ارزیاب'},
 {key:'identifier',label:'شماره پرونده'},
 {key:'registrationOrder',label:'شماره و تاریخ ثبت سفارش'},
 {key:'warehouseReceipt',label:'شماره و تاریخ قبض انبار'},
 {key:'vessel',label:'نوع کشتی'},
 {key:'cargo',label:'شرح کالا'},
 {key:'status',label:'خلاصه وضعیت مراحل'},
 {key:'nextAction',label:'اقدام بعدی'},
 {key:'amounts',label:'مبالغ و حقوق ورودی'},
 {key:'notes',label:'توضیحات آیتم‌ها'},
];
const companyFieldOptions:Array<{key:string;label:string}>=[
 {key:'company',label:'نمایش عنوان گروه شرکت'},
 {key:'date',label:'نمایش تاریخ گزارش'},
 {key:'document',label:'نمایش نام محموله'},
 {key:'bl',label:'نمایش بارنامه'},
 {key:'cottage',label:'نمایش کوتاژ'},
 {key:'summary',label:'نمایش خلاصه آماری'},
];
const defaultFields:ReportFields={
 company:true,date:true,document:true,bl:true,cottage:true,path:true,inspector:true,identifier:true,
 registrationOrder:true,warehouseReceipt:true,vessel:true,cargo:true,status:true,nextAction:true,
 amounts:false,notes:false,completed:true,inProgress:true,pending:true,blockers:true,
};
const defaultCompanyFields:ReportFields={company:true,date:true,document:true,bl:true,cottage:true,summary:true};
const field='w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--primary)]';
const card='rounded-2xl border app-border bg-[var(--surface)] p-4';
const reportTypeLabel=(value:ReportType)=>types.find(item=>item.value===value)?.label||value;
const booleanRecord=(value:unknown):Record<string,boolean>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter((entry):entry is [string,boolean]=>typeof entry[1]==='boolean'));
};
const savedList=(value:unknown,valid:(value:string)=>boolean)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==='string'&&valid(item)):[];
const isPhase=(value:string):value is Phase=>phaseOptions.some(option=>option.value===value);
const copyTextToClipboard=async(value:string)=>{
 try{
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(value);return;}
 }catch{/* Fall back for iOS webviews that deny the Clipboard API. */}
 const input=document.createElement('textarea');
 input.value=value;input.setAttribute('readonly','');
 input.style.position='fixed';input.style.opacity='0';input.style.pointerEvents='none';
 document.body.appendChild(input);input.focus();input.select();input.setSelectionRange(0,input.value.length);
 const copied=document.execCommand('copy');input.remove();
 if(!copied)throw new Error('CLIPBOARD_COPY_FAILED');
};

export const ShipmentReportAutomationPanel:React.FC<{shipmentId:string}>=({shipmentId})=>{
 const [destinations,setDestinations]=useState<Destination[]>([]);
 const [companies,setCompanies]=useState<Company[]>([]);
 const [schedules,setSchedules]=useState<Schedule[]>([]);
 const [destinationId,setDestinationId]=useState('');
 const [editingScheduleId,setEditingScheduleId]=useState('');
 const [editingShipmentId,setEditingShipmentId]=useState('');
 const [reportType,setReportType]=useState<ReportType>(shipmentId?'one_shipment':'today_activity');
 const [clientId,setClientId]=useState('');
 const [sendTime,setSendTime]=useState('15:00');
 const [includeChecklist,setIncludeChecklist]=useState(true);
 const [separateCompanies,setSeparateCompanies]=useState(true);
 const [phases,setPhases]=useState<Phase[]>(['pre','customs','exit','finance']);
 const [fields,setFields]=useState<ReportFields>(defaultFields);
 const [companyFields,setCompanyFields]=useState<ReportFields>(defaultCompanyFields);
 const [itemVisibility,setItemVisibility]=useState<Record<string,boolean>>({});
 const [itemOrder,setItemOrder]=useState<string[]>([]);
 const [digest,setDigest]=useState<Digest|null>(null);
 const [messageText,setMessageText]=useState('');
 const [previewLoading,setPreviewLoading]=useState(false);
 const [busy,setBusy]=useState(false);
 const [frameReady,setFrameReady]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const frameRef=useRef<HTMLIFrameElement|null>(null);
 const request=useCallback(async<T,>(url:string,init:RequestInit={}):Promise<T>=>{
  const headers=new Headers(init.headers);
  if(typeof init.body==='string'&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
  const response=await fetch(url,{...init,headers,credentials:'same-origin',cache:'no-store'});
  const data=await response.json().catch(()=>({})) as Record<string,unknown>;
  if(!response.ok||data.ok===false){
   const code=String(data.error||'');
   const messages:Record<string,string>={
    REPORT_TOO_LARGE_FOR_FREE_SEND_LIMIT:'این گزارش برای ارسال در محدودهٔ رایگان خیلی بزرگ است. جزئیات چک‌لیست را خاموش کن یا ارسال جداگانهٔ شرکت‌ها را غیرفعال کن.',
    NO_REPORT_ROWS:'در این گزارش موردی برای ارسال وجود ندارد.',
    REPORT_DESTINATION_NOT_FOUND:'مقصد گزارش فعال پیدا نشد؛ اتصال و مقصد پیام‌رسان را بررسی کن.',
    MESSENGER_ACCESS_SECRET_MISSING:'توکن ربات این پیام‌رسان در Worker تنظیم نشده است؛ مقصد دیگری را انتخاب کن.',
    INVALID_SCHEDULE:'زمان باید با گام‌های ۱۵ دقیقه‌ای ثبت شود.',
    SHIPMENT_NOT_FOUND:'محمولهٔ انتخاب‌شده پیدا نشد.',
    COMPANY_NOT_FOUND:'شرکت انتخاب‌شده پیدا نشد.',
   };
   if(code.startsWith('TELEGRAM_SEND_FAILED_401'))throw new Error('توکن ربات تلگرام نامعتبر یا منقضی است.');
   if(code.startsWith('TELEGRAM_SEND_FAILED_403'))throw new Error('ربات تلگرام اجازهٔ ارسال به این مقصد را ندارد؛ دسترسی ربات به گروه یا گفتگو را بررسی کن.');
   if(code.startsWith('TELEGRAM_SEND_FAILED_400'))throw new Error('تلگرام مقصد یا محتوای پیام را نپذیرفت؛ شناسهٔ مقصد و وضعیت عضویت ربات را بررسی کن.');
   if(code.startsWith('BALE_SEND_FAILED_'))throw new Error('ارسال به بله ناموفق شد؛ اتصال و دسترسی ربات بله را بررسی کن.');
   throw new Error(messages[code]||code||'درخواست ناموفق بود.');
  }
  return data as T;
 },[]);
 const options=useCallback(()=>({
  includeChecklist,separateCompanies,phases,statuses:[] as Status[],
  statusFilter:'all' as const,fields,companyFields,
  items:itemVisibility,order:itemOrder,
 }),[includeChecklist,separateCompanies,phases,fields,companyFields,itemVisibility,itemOrder]);
 const loadSettings=useCallback(async()=>{
  try{
   const result=await request<{destinations:Destination[];companies:Company[];schedules:Schedule[]}>('/api/messenger/shipment-report-automation');
   setDestinations(result.destinations||[]);
   setCompanies(result.companies||[]);
   setSchedules(result.schedules||[]);
   if(!destinationId&&result.destinations?.[0])setDestinationId(result.destinations[0].id);
  }catch(e){setError(e instanceof Error?e.message:'دریافت تنظیمات گزارش ناموفق بود.');}
 },[request,destinationId]);
 useEffect(()=>{void loadSettings();},[loadSettings]);
 const loadPreview=useCallback(async()=>{
  if(reportType==='one_shipment'&&!shipmentId){setDigest(null);setMessageText('');return;}
  if(['company_active','company_today'].includes(reportType)&&!clientId){setDigest(null);setMessageText('');return;}
  setPreviewLoading(true);setError('');
  try{
   const settings=options();
   const query=new URLSearchParams({
    type:reportType,includeChecklist:includeChecklist?'1':'0',phases:phases.join(','),
    fields:JSON.stringify(fields),companyFields:JSON.stringify(companyFields),
    items:JSON.stringify(itemVisibility),order:JSON.stringify(itemOrder),
    statuses:JSON.stringify(settings.statuses),statusFilter:settings.statusFilter,
   });
   if(clientId)query.set('clientId',clientId);
   if(shipmentId)query.set('shipmentId',shipmentId);
   const result=await request<{digest:Digest;report:string}>('/api/shipment-reports/digest?'+query.toString());
   setDigest(result.digest||null);
   setMessageText(typeof result.report==='string'?result.report:'');
  }catch(e){setDigest(null);setMessageText('');setError(e instanceof Error?e.message:'ساخت پیش‌نمایش ناموفق بود.');}
  finally{setPreviewLoading(false);}
 },[request,reportType,clientId,shipmentId,includeChecklist,phases,fields,companyFields,itemVisibility,itemOrder,options]);
 useEffect(()=>{void loadPreview();},[loadPreview]);
 useEffect(()=>{
  if(!frameReady||!digest)return;
  frameRef.current?.contentWindow?.postMessage({type:'CUSTOMS_SHIPMENT_REPORT_RENDER',payload:digest},window.location.origin);
 },[frameReady,digest]);
 const availableItems=useMemo(()=>{
  const byKey=new Map<string,ReportItemOption>();
  for(const company of digest?.companies||[])for(const report of company.shipments||[])for(const item of report.items||[]){
   if(!byKey.has(item.key))byKey.set(item.key,item);
  }
  const result=[...byKey.values()];
  if(!itemOrder.length)return result;
  const positions=new Map(itemOrder.map((key,index)=>[key,index]));
  return result.sort((a,b)=>(positions.get(a.key)??Number.MAX_SAFE_INTEGER)-(positions.get(b.key)??Number.MAX_SAFE_INTEGER));
 },[digest,itemOrder]);
 const selectedCount=availableItems.filter(item=>itemVisibility[item.key]!==false).length;
 const whatsappUrl=messageText?'https://wa.me/?text='+encodeURIComponent(messageText):'';
 const copyMessage=async()=>{
  if(!messageText)return;
  try{await copyTextToClipboard(messageText);setNotice('متن پیام گزارش کپی شد.');setError('');}
  catch{setError('کپی خودکار در این دستگاه در دسترس نیست؛ متن پیام را از کادر انتخاب و کپی کن.');}
 };
 const togglePhase=(phase:Phase,checked:boolean)=>setPhases(current=>checked?[...current,phase]:current.filter(item=>item!==phase));
 const moveItem=(key:string,direction:-1|1)=>{
  const base=itemOrder.length?itemOrder:[...availableItems.map(item=>item.key)];
  const current=base.indexOf(key);const target=current+direction;
  if(current<0||target<0||target>=base.length)return;
  const next=[...base];[next[current],next[target]]=[next[target],next[current]];setItemOrder(next);
 };
 const sendNow=async()=>{
  if(!destinationId){setError('ابتدا مقصد تلگرام را انتخاب کن.');return;}
  if(reportType==='one_shipment'&&!shipmentId){setError('ابتدا یک محموله را در بالای صفحه انتخاب کن.');return;}
  if(['company_active','company_today'].includes(reportType)&&!clientId){setError('برای این نوع گزارش باید شرکت را انتخاب کنی.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   const result=await request<{sent:number;reportTitle:string}>('/api/messenger/shipment-report-automation',{method:'POST',body:JSON.stringify({action:'send',destinationId,reportType,clientId:clientId||null,shipmentId:reportType==='one_shipment'?shipmentId:null,options:options()})});
   setNotice('گزارش «'+(result.reportTitle||reportTypeLabel(reportType))+'» در '+result.sent+' پیام به مقصد انتخاب‌شده ارسال شد.');
  }catch(e){setError(e instanceof Error?e.message:'ارسال گزارش به تلگرام ناموفق بود.');}
  finally{setBusy(false);}
 };
 const saveSchedule=async(e:React.FormEvent)=>{
  e.preventDefault();
  if(!destinationId){setError('مقصد گزارش را انتخاب کن.');return;}
  if(!/^([01][0-9]|2[0-3]):(00|15|30|45)$/.test(sendTime)){setError('زمان باید روی دقیقه‌های ۰۰، ۱۵، ۳۰ یا ۴۵ باشد.');return;}
  const targetShipmentId=editingScheduleId?(editingShipmentId||shipmentId):shipmentId;
  if(reportType==='one_shipment'&&!targetShipmentId){setError('برای گزارش یک محموله، ابتدا محموله را انتخاب کن.');return;}
  if(['company_active','company_today'].includes(reportType)&&!clientId){setError('شرکت موردنظر را انتخاب کن.');return;}
  setBusy(true);setError('');setNotice('');
  try{
   await request('/api/messenger/shipment-report-automation',{method:'POST',body:JSON.stringify({
    action:editingScheduleId?'update':'create',
    scheduleId:editingScheduleId||undefined,
    destinationId,reportType,clientId:clientId||null,
    shipmentId:reportType==='one_shipment'?targetShipmentId:null,
    sendTime,title:reportTypeLabel(reportType),options:options()
   })});
   setNotice(editingScheduleId?'زمان‌بندی ویرایش شد.':'زمان‌بندی جدید ثبت شد.');
   setEditingScheduleId('');setEditingShipmentId('');
   await loadSettings();
  }catch(e){setError(e instanceof Error?e.message:'ثبت زمان‌بندی ناموفق بود.');}
  finally{setBusy(false);}
 };
 const editSchedule=(item:Schedule)=>{
  setEditingScheduleId(item.id);
  setEditingShipmentId(item.shipment_id||'');
  setDestinationId(item.messenger_chat_id);
  setReportType(item.report_type);
  setClientId(item.client_id||'');
  setSendTime(item.send_time);
  try{
   const saved=JSON.parse(item.options_json||'{}') as Record<string,unknown>;
   setIncludeChecklist(saved.includeChecklist!==false);
   setSeparateCompanies(saved.separateCompanies===true);
   setPhases(savedList(saved.phases,isPhase) as Phase[] || ['pre','customs','exit','finance']);
   setFields({...defaultFields,...booleanRecord(saved.fields)});
   setCompanyFields({...defaultCompanyFields,...booleanRecord(saved.companyFields)});
   setItemVisibility(booleanRecord(saved.items));
   setItemOrder(savedList(saved.order,value=>value.length<=160));
  }catch{
   setIncludeChecklist(true);setSeparateCompanies(true);
   setPhases(['pre','customs','exit','finance']);
   setFields(defaultFields);setCompanyFields(defaultCompanyFields);
   setItemVisibility({});setItemOrder([]);
  }
  setNotice('در حال ویرایش: '+(item.title||reportTypeLabel(item.report_type)));
  setError('');
 };
 const cancelEdit=()=>{
  setEditingScheduleId('');setEditingShipmentId('');
  setNotice('ویرایش لغو شد.');
 };
 const toggleSchedule=async(item:Schedule)=>{
  setBusy(true);setError('');setNotice('');
  try{
   await request('/api/messenger/shipment-report-automation',{method:'POST',body:JSON.stringify({action:'toggle',scheduleId:item.id,enabled:!item.enabled})});
   await loadSettings();setNotice('وضعیت زمان‌بندی تغییر کرد.');
  }catch(e){setError(e instanceof Error?e.message:'تغییر زمان‌بندی ناموفق بود.');}
  finally{setBusy(false);}
 };
 const deleteSchedule=async(item:Schedule)=>{
  setBusy(true);setError('');setNotice('');
  try{
   await request('/api/messenger/shipment-report-automation',{method:'POST',body:JSON.stringify({action:'delete',scheduleId:item.id})});
   await loadSettings();setNotice('زمان‌بندی غیرفعال شد.');
  }catch(e){setError(e instanceof Error?e.message:'غیرفعال‌کردن زمان‌بندی ناموفق بود.');}
  finally{setBusy(false);}
 };
 return <section className={card+' mt-5 space-y-4'} dir="rtl">
  <header className="flex flex-wrap items-center justify-between gap-3">
   <div><h2 className="text-lg font-black">ارسال و زمان‌بندی گزارش تلگرام</h2><p className="mt-1 text-xs app-muted">قالب ریپورت برای پیش‌نمایش، ارسال فوری و گزارش‌های زمان‌بندی‌شده</p></div>
   <button type="button" onClick={()=>{void loadSettings();void loadPreview();}} disabled={busy||previewLoading} className="flex items-center gap-2 rounded-xl border app-border px-3 py-2 text-xs"><RefreshCw size={15}/> تازه‌سازی</button>
  </header>
  {error&&<div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-500">{error}</div>}
  {notice&&<div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-600 flex gap-2"><CheckCircle2 size={17}/>{notice}</div>}
  <div className="grid gap-3 sm:grid-cols-2">
   <label className="text-xs font-bold">نوع گزارش
    <select className={field+' mt-1'} value={reportType} onChange={e=>setReportType(e.target.value as ReportType)}>{types.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select>
   </label>
   <label className="text-xs font-bold">مقصد تلگرام / بله
    <select className={field+' mt-1'} value={destinationId} onChange={e=>setDestinationId(e.target.value)}><option value="">انتخاب مقصد گزارش</option>{destinations.map(item=><option key={item.id} value={item.id}>{item.platform==='telegram'?'تلگرام':'بله'} · {item.display_name||item.external_chat_id} · {item.connection_name}</option>)}</select>
   </label>
   {['company_active','company_today'].includes(reportType)&&<label className="text-xs font-bold sm:col-span-2">شرکت
    <select className={field+' mt-1'} value={clientId} onChange={e=>setClientId(e.target.value)}><option value="">انتخاب شرکت</option>{companies.map(item=><option key={item.id} value={item.id}>{item.name} · {Number(item.shipment_count||0).toLocaleString('fa-IR')} محموله</option>)}</select>
   </label>}
  </div>
  <div className="rounded-xl border app-border bg-[var(--surface-2)] p-3 space-y-3">
   <b className="text-sm">مراحل ریپورت</b>
   <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">{phaseOptions.map(item=><label key={item.value} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={phases.includes(item.value)} onChange={e=>togglePhase(item.value,e.target.checked)}/>{item.label}</label>)}</div>
   <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeChecklist} onChange={e=>setIncludeChecklist(e.target.checked)}/> نمایش جزئیات چک‌لیست در قالب گزارش</label>
   <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={separateCompanies} onChange={e=>setSeparateCompanies(e.target.checked)}/> ارسال گزارش هر شرکت در پیام جداگانه (برای گزارش‌های چندشرکتی)</label>
  </div>
  <details className="rounded-xl border app-border p-3" open>
   <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold">فیلدهای قابل‌نمایش <ChevronDown size={16}/></summary>
   <p className="mt-2 text-xs app-muted">هر فیلدی را خاموش کنی، در پیش‌نمایش، متن ارسالی و زمان‌بندی حذف می‌شود.</p>
   <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {reportFieldOptions.map(item=><label key={item.key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={fields[item.key]!==false} onChange={e=>setFields(current=>({...current,[item.key]:e.target.checked}))}/>{item.label}</label>)}
   </div>
   <p className="mt-3 text-xs font-bold">چیدمان گروه شرکت‌ها</p>
   <div className="mt-2 grid gap-2 sm:grid-cols-2">
    {companyFieldOptions.map(item=><label key={item.key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={companyFields[item.key]!==false} onChange={e=>setCompanyFields(current=>({...current,[item.key]:e.target.checked}))}/>{item.label}</label>)}
   </div>
  </details>
  <details className="rounded-xl border app-border p-3">
   <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold">وضعیت‌ها و آیتم‌های چک‌لیست <ChevronDown size={16}/></summary>
   <div className="mt-3 grid grid-cols-2 gap-2">
    {statusFields.map(item=><label key={item.key} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={fields[item.field]!==false} onChange={e=>setFields(current=>({...current,[item.field]:e.target.checked}))}/>{item.icon} {item.label}</label>)}
   </div>
   <div className="mt-3 flex items-center justify-between gap-2"><b className="text-xs">آیتم‌های موجود در گزارش</b><span className="text-xs app-muted">{selectedCount.toLocaleString('fa-IR')} از {availableItems.length.toLocaleString('fa-IR')}</span></div>
   {previewLoading?<p className="mt-2 text-xs app-muted">برای فهرست آیتم‌ها، پیش‌نمایش در حال به‌روزرسانی است…</p>
    :availableItems.length===0?<p className="mt-2 text-xs app-muted">برای این نوع گزارش هنوز آیتمی برنگشته است. با انتخاب محموله یا شرکت، آیتم‌ها فهرست می‌شوند.</p>
    :<div className="mt-2 max-h-80 space-y-2 overflow-auto">
      {availableItems.map((item,index)=><div key={item.key} className="flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-2 py-2">
       <input aria-label={'نمایش '+item.title} type="checkbox" checked={itemVisibility[item.key]!==false} onChange={e=>setItemVisibility(current=>({...current,[item.key]:e.target.checked}))}/>
       <div className="min-w-0 flex-1"><b className="block truncate text-xs">{item.title}</b><small className="text-xs app-muted">{phaseOptions.find(phase=>phase.value===item.phase)?.label||item.phase}{item.group?' · '+item.group:''}</small></div>
       <button type="button" aria-label="انتقال به بالا" disabled={index===0} onClick={()=>moveItem(item.key,-1)} className="rounded border app-border p-1 disabled:opacity-30"><ChevronUp size={14}/></button>
       <button type="button" aria-label="انتقال به پایین" disabled={index===availableItems.length-1} onClick={()=>moveItem(item.key,1)} className="rounded border app-border p-1 disabled:opacity-30"><ChevronDown size={14}/></button>
      </div>)}
     </div>}
  </details>
  <p className="text-xs app-muted">گزارش حداکثر ۱۰۰ محموله را بررسی می‌کند. ترتیب آیتم‌ها، فیلدها و وضعیت‌ها در پیش‌نمایش و متن تلگرام یکسان اعمال می‌شوند.</p>
  <div className="flex flex-wrap items-center gap-2">
   <button type="button" onClick={()=>void sendNow()} disabled={busy||previewLoading||!destinationId||!digest?.totals.shipments} className="flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"><Send size={16}/> ارسال گزارش به تلگرام / بله</button>
   <span className="text-xs app-muted">{previewLoading?'در حال ساخت پیش‌نمایش…':digest?Number(digest.totals.companies||0).toLocaleString('fa-IR')+' شرکت · '+Number(digest.totals.shipments||0).toLocaleString('fa-IR')+' محموله':reportType==='one_shipment'&&!shipmentId?'ابتدا محموله را انتخاب کن':'پیش‌نمایش در دسترس نیست'}</span>
  </div>
  <div className="overflow-hidden rounded-xl border app-border">
   <div className="border-b app-border px-3 py-2"><b className="text-sm">پیش‌نمایش قالب گزارش سایت</b></div>
   <iframe ref={frameRef} src="/shipment-report.html" title="پیش‌نمایش قالب گزارش محموله" onLoad={()=>setFrameReady(true)} className="block h-[640px] w-full bg-white" sandbox="allow-scripts allow-same-origin allow-modals allow-downloads"/>
  </div>
  {messageText&&<section className="rounded-xl border app-border p-3 space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2">
    <b className="text-sm">متن آمادهٔ کپی و ارسال به واتساپ</b>
    <div className="flex flex-wrap gap-2">
     <button type="button" onClick={()=>void copyMessage()} className="rounded-lg border app-border px-3 py-2 text-xs font-bold">کپی پیام</button>
     <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[var(--primary)] px-3 py-2 text-xs font-bold text-white">ارسال به واتساپ</a>
    </div>
   </div>
   <textarea readOnly value={messageText} rows={8} aria-label="متن پیام آماده ارسال" className={field+' w-full resize-y leading-7'} dir="rtl"/>
  </section>}
  <form onSubmit={saveSchedule} className="rounded-xl border app-border p-3 space-y-3">
   <div className="flex items-center gap-2"><Clock3 size={17}/><b className="text-sm">{editingScheduleId?'ویرایش زمان‌بندی':'افزودن زمان ارسال خودکار'}</b></div>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="text-xs font-bold">ساعت ارسال (تهران)
     <input className={field+' mt-1'} type="time" step={900} value={sendTime} onChange={e=>setSendTime(e.target.value)}/>
    </label>
    <div className="rounded-lg bg-[var(--surface-2)] p-3 text-xs leading-6 app-muted">می‌توانی برای هر نوع گزارش یک یا چند زمان جدا ثبت کنی. زمان‌بندی با منطقهٔ زمانی تهران و دقت ۱۵ دقیقه اجرا می‌شود.</div>
   </div>
   <div className="flex flex-wrap gap-2">
    <button disabled={busy||!destinationId} className="rounded-xl border app-border px-4 py-2.5 text-sm font-bold disabled:opacity-50">{editingScheduleId?'ذخیرهٔ تغییرات':'ثبت این زمان‌بندی'}</button>
    {editingScheduleId&&<button type="button" disabled={busy} onClick={cancelEdit} className="rounded-xl border app-border px-4 py-2.5 text-sm">لغو ویرایش</button>}
   </div>
  </form>
  <div className="space-y-2">
   <p className="text-xs app-muted">هر ۱۵ دقیقه یک زمان‌بندی اجرا می‌شود؛ اگر چند گزارش هم‌زمان سررسید شوند، بقیه در نوبت بعدی صف می‌مانند.</p>
   <div className="flex items-center justify-between gap-2"><b className="text-sm">زمان‌بندی‌های ثبت‌شده</b><span className="text-xs app-muted">{schedules.length.toLocaleString('fa-IR')} مورد</span></div>
   {!schedules.length&&<p className="rounded-xl bg-[var(--surface-2)] p-3 text-xs app-muted">هنوز زمان‌بندی اختصاصی ثبت نشده است.</p>}
   {schedules.map(item=><article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border app-border p-3">
    <div className="min-w-0"><b className="text-sm">{item.title||reportTypeLabel(item.report_type)}</b><p className="mt-1 text-xs app-muted">{item.send_time} تهران · {reportTypeLabel(item.report_type)} · {item.destination_name||'مقصد گزارش'}{item.client_name?' · '+item.client_name:''}{item.shipment_name?' · '+item.shipment_name:''}{item.bill_of_lading_no?' · '+item.bill_of_lading_no:''}</p></div>
    <div className="flex gap-2">
     <button type="button" disabled={busy} onClick={()=>editSchedule(item)} className="rounded-lg border app-border px-3 py-2 text-xs font-bold">ویرایش</button>
     <button type="button" disabled={busy} onClick={()=>void toggleSchedule(item)} className="rounded-lg border app-border px-3 py-2 text-xs font-bold">{item.enabled?'خاموش کردن':'روشن کردن'}</button>
     <button type="button" aria-label="غیرفعال‌کردن زمان‌بندی" disabled={busy} onClick={()=>void deleteSchedule(item)} className="rounded-lg border border-red-500/30 px-3 py-2 text-red-500"><Trash2 size={15}/></button>
    </div>
   </article>)}
  </div>
 </section>;
};
export default ShipmentReportAutomationPanel;
