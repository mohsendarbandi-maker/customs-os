import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {AlertCircle,Clipboard,RefreshCw,Search,Share2} from 'lucide-react';
import {useSearchParams} from 'react-router-dom';

type Shipment={
 id:string;
 display_name:string|null;
 bill_of_lading_no:string|null;
 shipping_line:string|null;
 current_status:string|null;
 finance_status:string|null;
 client_name:string|null;
 kottaj_number:string|null;
 declaration_date:string|null;
 declaration_id:string|null;
};
type ReportCategory='done'|'progress'|'pending'|'blocker';
type ReportData={
 reportDate:string;
 shipment:{
  id:string;displayName:string;billOfLadingNo:string|null;shippingLine:string|null;
  clientName:string|null;caseNumber:string|null;warehouseReceiptNo:string|null;
  customsOfficeName:string|null;customsOfficeCode:string|null;kottajNumber:string|null;
  declarationDate:string|null;customsPath:string|null;customsRegime:string|null;
  cargoDescription:string|null;tariffCode:string|null;sataCode:string|null;
  totalDutiesIrr:number|null;financeStatus:string|null;shipPassed:boolean;declarationId:string|null;
 };
 milestones:{declared:boolean;permitIssued:boolean};
 items:Array<{title:string;detail?:string;note?:string|null;category:ReportCategory;phase:string}>;
};
type ReportResponse={ok:boolean;data:ReportData;report:string};
const categoryLabels:Record<ReportCategory,string>={done:'انجام شده',progress:'در حال انجام',pending:'در انتظار اقدام',blocker:'موانع / نیازمند پیگیری'};
const categoryIcons:Record<ReportCategory,string>={done:'✅',progress:'🔄',pending:'⏳',blocker:'⚠️'};
const field="w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--primary)]";
const reportCheckboxes:Array<{key:ReportCategory;label:string}>=[
 {key:'done',label:'انجام شده'},
 {key:'progress',label:'در حال انجام'},
 {key:'pending',label:'در انتظار اقدام'},
 {key:'blocker',label:'موانع / پیگیری'},
];
export const ShipmentReportsPage:React.FC=()=>{
 const [params,setParams]=useSearchParams();
 const [shipments,setShipments]=useState<Shipment[]>([]);
 const [selected,setSelected]=useState(params.get('shipmentId')||'');
 const [query,setQuery]=useState('');
 const [statuses,setStatuses]=useState<ReportCategory[]>([]);
 const [showDate,setShowDate]=useState(true);
 const [showCottage,setShowCottage]=useState(true);
 const [showRoute,setShowRoute]=useState(true);
 const [showAmounts,setShowAmounts]=useState(true);
 const [showNotes,setShowNotes]=useState(false);
 const [data,setData]=useState<ReportData|null>(null);
 const [report,setReport]=useState('');
 const [loading,setLoading]=useState(true);
 const [reportLoading,setReportLoading]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const api=useCallback(async<T,>(path:string):Promise<T>=>{
  const response=await fetch(path,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  const body=await response.json().catch(()=>({})) as Record<string,unknown>;
  if(!response.ok||body.ok===false)throw new Error(String(body.error||'دریافت اطلاعات ناموفق بود.'));
  return body as T;
 },[]);
 const loadShipments=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const result=await api<{shipments:Shipment[]}>('/api/shipment-reports');
   const rows=result.shipments||[];setShipments(rows);
   const fromUrl=params.get('shipmentId')||'';
   if(fromUrl&&rows.some(row=>row.id===fromUrl))setSelected(fromUrl);
   else if(selected&&!rows.some(row=>row.id===selected))setSelected('');
  }catch(e){setError(e instanceof Error?e.message:'دریافت محموله‌ها ناموفق بود.');}
  finally{setLoading(false);}
 },[api,params,selected]);
 useEffect(()=>{void loadShipments();},[loadShipments]);
 const reportUrl=useMemo(()=>{
  if(!selected)return '';
  const search=new URLSearchParams();
  if(statuses.length)search.set('statuses',statuses.join(','));
  search.set('date',showDate?'1':'0');
  search.set('cottage',showCottage?'1':'0');
  search.set('route',showRoute?'1':'0');
  search.set('amounts',showAmounts?'1':'0');
  search.set('notes',showNotes?'1':'0');
  return '/api/shipment-reports/'+encodeURIComponent(selected)+'?'+search.toString();
 },[selected,statuses,showDate,showCottage,showRoute,showAmounts,showNotes]);
 const loadReport=useCallback(async()=>{
  if(!reportUrl){setData(null);setReport('');return;}
  setReportLoading(true);setError('');
  try{const result=await api<ReportResponse>(reportUrl);setData(result.data);setReport(result.report||'');}
  catch(e){setData(null);setReport('');setError(e instanceof Error?e.message:'ساخت گزارش محموله ناموفق بود.');}
  finally{setReportLoading(false);}
 },[api,reportUrl]);
 useEffect(()=>{void loadReport();},[loadReport]);
 const filteredShipments=useMemo(()=>{
  const q=query.trim().toLocaleLowerCase();
  if(!q)return shipments;
  return shipments.filter(s=>[s.display_name,s.bill_of_lading_no,s.shipping_line,s.client_name,s.kottaj_number]
   .filter(Boolean).join(' ').toLocaleLowerCase().includes(q));
 },[shipments,query]);
 const selectedShipment=shipments.find(s=>s.id===selected)||null;
 const chooseShipment=(id:string)=>{
  setSelected(id);const next=new URLSearchParams(params);
  if(id)next.set('shipmentId',id);else next.delete('shipmentId');
  setParams(next);
 };
 const toggleStatus=(category:ReportCategory,checked:boolean)=>{
  setStatuses(current=>checked?[...current,category]:current.filter(item=>item!==category));
 };
 const copyReport=async()=>{
  if(!report)return;
  try{await navigator.clipboard.writeText(report);setNotice('متن گزارش کپی شد.');}
  catch{setNotice('کپی خودکار ممکن نیست؛ متن گزارش را انتخاب و کپی کنید.');}
 };
 const shareReport=async()=>{
  if(!report)return;
  try{if(navigator.share)await navigator.share({text:report});else await copyReport();}
  catch{/* user dismissed share */}
 };
 return <main className="shipment-reports-page" dir="rtl">
  <header className="reports-hero">
   <div><span className="showcase-kicker">D1 CHECKLIST · AUTOMATIC REPORT</span><h1>گزارش محموله</h1>
    <p>گزارش زنده از چک‌لیست و گردش‌کار واقعی محموله؛ بدون ثبت دستی وضعیت‌های تکراری.</p>
   </div>
   <button onClick={()=>{void loadShipments();void loadReport();}} disabled={loading||reportLoading}><RefreshCw size={16}/> تازه‌سازی</button>
  </header>
  <section className="reports-layout">
   <aside className="reports-compose">
    <div className="reports-panel-title"><span>📦</span><div><b>انتخاب محموله</b><small>گزارش از اطلاعات فعلی سایت ساخته می‌شود</small></div></div>
    <label>جست‌وجوی محموله
     <div className="relative"><Search size={16} className="absolute right-3 top-3 app-muted"/><input className={field+" pr-9"} value={query} onChange={e=>setQuery(e.target.value)} placeholder="نام، بارنامه، صاحب کالا یا کوتاژ…"/></div>
    </label>
    <label>محموله
     <select className={field} value={selected} onChange={e=>chooseShipment(e.target.value)}>
      <option value="">انتخاب کنید…</option>
      {filteredShipments.map(s=><option key={s.id} value={s.id}>{s.display_name||s.bill_of_lading_no||s.id} · {s.bill_of_lading_no||'بدون بارنامه'}</option>)}
     </select>
    </label>
    {selectedShipment&&<div className="reports-selected-shipment">
     <b>{selectedShipment.display_name||'محموله'}</b>
     <small>{selectedShipment.client_name||'صاحب کالا ثبت نشده'} · {selectedShipment.bill_of_lading_no||'بدون بارنامه'}</small>
     {selectedShipment.kottaj_number&&<small>کوتاژ: {selectedShipment.kottaj_number}</small>}
    </div>}
    <div className="reports-panel-title mt-5"><span>☑️</span><div><b>فیلتر وضعیت‌ها</b><small>چند وضعیت را هم‌زمان انتخاب کن</small></div></div>
    <div className="grid gap-2 sm:grid-cols-2">
     {reportCheckboxes.map(item=><label key={item.key} className="opt-check">
      <input type="checkbox" checked={statuses.includes(item.key)} onChange={e=>toggleStatus(item.key,e.target.checked)}/>
      {categoryIcons[item.key]} {item.label}
     </label>)}
    </div>
    <p className="text-xs app-muted">اگر هیچ وضعیتی انتخاب نشود، همهٔ وضعیت‌ها نمایش داده می‌شوند.</p>
    <div className="reports-panel-title mt-4"><span>⚙️</span><div><b>فیلدهای اصلی گزارش</b><small>فقط اطلاعات موردنیاز را نمایش بده</small></div></div>
    <div className="grid gap-2 sm:grid-cols-2">
     <label className="opt-check"><input type="checkbox" checked={showDate} onChange={e=>setShowDate(e.target.checked)}/> تاریخ گزارش</label>
     <label className="opt-check"><input type="checkbox" checked={showCottage} onChange={e=>setShowCottage(e.target.checked)}/> شماره و تاریخ اظهار</label>
     <label className="opt-check"><input type="checkbox" checked={showRoute} onChange={e=>setShowRoute(e.target.checked)}/> مسیر و مشخصات گمرک</label>
     <label className="opt-check"><input type="checkbox" checked={showAmounts} onChange={e=>setShowAmounts(e.target.checked)}/> مبالغ و عوارض</label>
     <label className="opt-check"><input type="checkbox" checked={showNotes} onChange={e=>setShowNotes(e.target.checked)}/> توضیحات آیتم‌ها</label>
    </div>
   </aside>
   <section className="reports-history">
    <div className="reports-history-head"><div><span className="showcase-kicker">LIVE CHECKLIST REPORT</span><h2>پیش‌نمایش گزارش</h2>
      <p>{data?data.items.length.toLocaleString('fa-IR')+' وضعیت خوانده‌شده از چک‌لیست':''}</p>
     </div>
     <div className="flex flex-wrap gap-2">
      <button onClick={()=>void copyReport()} disabled={!report||reportLoading}><Clipboard size={15}/> کپی</button>
      <button onClick={()=>void shareReport()} disabled={!report||reportLoading}><Share2 size={15}/> اشتراک‌گذاری</button>
     </div>
    </div>
    {!selected?<div className="showcase-empty">برای ساخت گزارش، ابتدا یک محموله انتخاب کنید.</div>
     :reportLoading?<div className="showcase-empty">در حال خواندن چک‌لیست و ساخت گزارش…</div>
     :report?<><div className="reports-selected-shipment mb-3">
       <div className="flex flex-wrap gap-2 text-xs">
        <span>{data?.milestones.declared?'✅ اظهار ثبت شده':'⏳ در انتظار اظهار'}</span>
        {data?.milestones.permitIssued&&<span>✅ پروانه شد</span>}
        {data?.shipment.shipPassed&&<span>✅ درب خروج ثبت شده</span>}
       </div>
       {data?.shipment.financeStatus&&<small>وضعیت مالی: {data.shipment.financeStatus==='closed'?'تسویه نهایی':data.shipment.financeStatus==='ready'?'آماده تسویه':'در انتظار آماده‌سازی'}</small>}
      </div>
      <pre className="report-preview whitespace-pre-wrap break-words">{report}</pre>
     </>:<div className="showcase-empty">هنوز گزارشی برای این محموله تولید نشده است.</div>}
    {error&&<div role="alert" className="reports-error"><AlertCircle size={16}/>{error}</div>}
    {notice&&<p role="status" className="reports-success">{notice}</p>}
   </section>
  </section>
 </main>;
};
export default ShipmentReportsPage;
