import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Bell,CalendarClock,CheckCircle2,Circle,Pencil,Plus,RefreshCw,Trash2,Users,X} from 'lucide-react';
import {useAuth} from '../../context/AuthContext';
import {addJalaliDays,formatJalaliDateTime,startOfTehranDay} from '../../lib/jalali';
import {JalaliDateTimePicker} from './JalaliDateTimePicker';
import {cloudflareRemindersApi,type CloudflareReminderRecord} from '../../lib/cloudflareReminders';
import {cloudflareShipmentsApi,type CloudflareShipmentRecord} from '../../lib/cloudflareShipments';
import {readDraftValue,removeDraftValue,writeDraftValue} from '../../lib/draftStorage';
type Filter='open'|'done'|'all';
type QuickShipment={id:string;label:string;caseId:string|null;billOfLadingNo:string|null};
const shipmentOption=(row:CloudflareShipmentRecord):QuickShipment=>({id:row.id,label:row.display_name||row.vessel_name||row.bill_of_lading_no||('محموله '+row.id.slice(0,8)),caseId:row.case_id,billOfLadingNo:row.bill_of_lading_no});
export const RemindersPage:React.FC=()=>{
 const {profile,user}=useAuth();const qc=useQueryClient();
 const [filter,setFilter]=useState<Filter>('open'),[title,setTitle]=useState(''),[notes,setNotes]=useState('');
 const [dueAt,setDueAt]=useState(()=>new Date(Date.now()+3600000)),[allDay,setAllDay]=useState(false);
 const [priority,setPriority]=useState<CloudflareReminderRecord['priority']>('normal');
 const [visibility,setVisibility]=useState<CloudflareReminderRecord['visibility']>('private');
 const [picker,setPicker]=useState(false),[editing,setEditing]=useState<CloudflareReminderRecord|null>(null),[formError,setFormError]=useState('');
 const [searchPanelVisible,setSearchPanelVisible]=useState(false),[search,setSearch]=useState('');
 const searchInputRef=useRef<HTMLInputElement|null>(null);
 const [quickShipment,setQuickShipment]=useState<QuickShipment|null>(null),[quickShipmentSearch,setQuickShipmentSearch]=useState('');
 const [quickShipmentResults,setQuickShipmentResults]=useState<QuickShipment[]>([]),[quickShipmentBusy,setQuickShipmentBusy]=useState(false),[quickShipmentError,setQuickShipmentError]=useState('');
 const shipmentSearchSeq=useRef(0);
 const composerDraftKey=user?.id&&profile?.organization_id?'customs-os-reminder-composer-v2:'+encodeURIComponent(user.id)+':'+encodeURIComponent(profile.organization_id):null;
 const [draftLoadedKey,setDraftLoadedKey]=useState<string|null>(null),[draftStatus,setDraftStatus]=useState<'idle'|'saving'|'saved'|'error'>('idle');
 const start=useMemo(()=>startOfTehranDay(),[]),end=useMemo(()=>addJalaliDays(start,1),[start]);
 const range=useMemo(()=>({start:start.toISOString(),end:end.toISOString()}),[start,end]);
 useEffect(()=>{
  let cancelled=false;
  setDraftLoadedKey(null);
  setTitle('');setNotes('');setDueAt(new Date(Date.now()+3600000));setAllDay(false);
  setPriority('normal');setVisibility('private');setQuickShipment(null);setQuickShipmentSearch('');setQuickShipmentResults([]);
  if(!composerDraftKey){setDraftStatus('idle');return()=>{cancelled=true;};}
  const restore=async()=>{
   let saved:Record<string,unknown>|null=null;
   const legacyKey='customs-os-reminder-composer-v1:'+user?.id+':'+profile?.organization_id;
   try{
    const legacyRaw=sessionStorage.getItem('customs-os-reminder-composer-v1:'+user?.id+':'+profile?.organization_id);
    if(legacyRaw){
     const legacy=JSON.parse(legacyRaw) as unknown;
     if(legacy&&typeof legacy==='object'&&!Array.isArray(legacy)){
      if(await writeDraftValue(composerDraftKey,legacy)){
       saved=legacy as Record<string,unknown>;
       try{sessionStorage.removeItem(legacyKey);}catch{}
      }
     }
    }
   }catch(error){console.warn('[Reminders] legacy draft migration failed:',error);}
   if(!saved){
    try{
     const durable=await readDraftValue(composerDraftKey);
     if(durable&&typeof durable==='object'&&!Array.isArray(durable))saved=durable as Record<string,unknown>;
    }catch(error){console.warn('[Reminders] durable draft restore failed:',error);}
   }
   if(cancelled)return;
   setTitle(typeof saved?.title==='string'?saved.title:typeof saved?.text==='string'?saved.text:'');
   setNotes(typeof saved?.notes==='string'?saved.notes:'');
   const storedDue=typeof saved?.dueAt==='string'?new Date(saved.dueAt):null;
   if(storedDue&&Number.isFinite(storedDue.getTime()))setDueAt(storedDue);
   setAllDay(typeof saved?.allDay==='boolean'?saved.allDay:false);
   setPriority(saved?.priority==='low'||saved?.priority==='normal'||saved?.priority==='high'||saved?.priority==='urgent'?saved.priority:'normal');
   setVisibility(saved?.visibility==='team'?'team':'private');
   const rawShipment=saved?.shipment as Record<string,unknown>|null|undefined;
   if(rawShipment&&typeof rawShipment.id==='string'&&typeof rawShipment.label==='string'){
    setQuickShipment({
     id:rawShipment.id,label:rawShipment.label,
     caseId:typeof rawShipment.caseId==='string'?rawShipment.caseId:null,
     billOfLadingNo:typeof rawShipment.billOfLadingNo==='string'?rawShipment.billOfLadingNo:null,
    });
   }
   setDraftStatus(saved?'saved':'idle');
   setDraftLoadedKey(composerDraftKey);
  };
  void restore().catch(error=>{
   if(cancelled)return;
   console.warn('[Reminders] draft restore failed:',error);
   setDraftStatus('error');setDraftLoadedKey(composerDraftKey);
  });
  return()=>{cancelled=true;};
 },[composerDraftKey,user?.id,profile?.organization_id]);

 useEffect(()=>{
  if(!composerDraftKey||draftLoadedKey!==composerDraftKey||editing)return;
  const hasDraft=Boolean(title.trim()||notes.trim()||quickShipment);
  if(!hasDraft){
   void removeDraftValue(composerDraftKey).then(()=>setDraftStatus('idle')).catch(error=>{
    console.warn('[Reminders] empty draft cleanup failed:',error);setDraftStatus('error');
   });
   return;
  }
  const saved={title,text:title,notes,dueAt:dueAt.toISOString(),allDay,priority,visibility,shipment:quickShipment,savedAt:Date.now()};
  const persistNow=()=>{
   if(!composerDraftKey||draftLoadedKey!==composerDraftKey)return;
   setDraftStatus('saving');
   try{window.localStorage.setItem(composerDraftKey,JSON.stringify(saved));}catch{}
   void writeDraftValue(composerDraftKey,saved).then(ok=>setDraftStatus(ok?'saved':'error')).catch(error=>{
    console.warn('[Reminders] draft persistence failed:',error);setDraftStatus('error');
   });
  };
  const persistWhenHidden=()=>{if(document.visibilityState==='hidden')persistNow();};
  window.addEventListener('pagehide',persistNow);
  document.addEventListener('visibilitychange',persistWhenHidden);
  const timer=window.setTimeout(persistNow,300);
  return()=>{
   window.removeEventListener('pagehide',persistNow);
   document.removeEventListener('visibilitychange',persistWhenHidden);
   window.clearTimeout(timer);
  };
 },[composerDraftKey,draftLoadedKey,editing,title,notes,dueAt,allDay,priority,visibility,quickShipment]);

 useEffect(()=>{
  const query=quickShipmentSearch.trim();
  const sequence=++shipmentSearchSeq.current;
  if(query.length<2){
   setQuickShipmentResults([]);setQuickShipmentBusy(false);setQuickShipmentError('');
   return;
  }
  const timer=window.setTimeout(()=>{
   setQuickShipmentBusy(true);setQuickShipmentError('');
   void cloudflareShipmentsApi.list({search:query,limit:8}).then(response=>{
    if(sequence!==shipmentSearchSeq.current)return;
    setQuickShipmentResults(response.items.map(shipmentOption));
   }).catch(error=>{
    if(sequence!==shipmentSearchSeq.current)return;
    setQuickShipmentResults([]);
    setQuickShipmentError(error instanceof Error?error.message:'جست‌وجوی محموله ناموفق بود.');
   }).finally(()=>{
    if(sequence===shipmentSearchSeq.current)setQuickShipmentBusy(false);
   });
  },250);
  return()=>window.clearTimeout(timer);
 },[quickShipmentSearch]);

 const list=useQuery({queryKey:['cloudflare-reminders',profile?.organization_id,filter,search],enabled:Boolean(profile?.organization_id),staleTime:15000,queryFn:()=>cloudflareRemindersApi.list({filter,search,limit:100})});
 useEffect(()=>{if(searchPanelVisible)searchInputRef.current?.focus();},[searchPanelVisible]);
 const stats=useQuery({queryKey:['cloudflare-reminders-summary',profile?.organization_id,range.start,range.end],enabled:Boolean(profile?.organization_id),staleTime:15000,queryFn:()=>cloudflareRemindersApi.summary(range)});
 const refresh=async()=>{await Promise.all([
   qc.invalidateQueries({queryKey:['cloudflare-reminders']}),qc.invalidateQueries({queryKey:['cloudflare-reminders-summary']}),
 ]);};
 const reset=()=>{if(composerDraftKey)void removeDraftValue(composerDraftKey);setEditing(null);setTitle('');setNotes('');setDueAt(new Date(Date.now()+3600000));setAllDay(false);setPriority('normal');setVisibility('private');setQuickShipment(null);setQuickShipmentSearch('');setQuickShipmentResults([]);setFormError('');setDraftStatus('idle');};
 const create=useMutation({mutationFn:()=>cloudflareRemindersApi.create({title,notes:notes.trim()||null,dueAt:dueAt.toISOString(),priority,kind:quickShipment?'shipment':'other',visibility,allDay,entityType:quickShipment?'shipments':null,entityId:quickShipment?.id??null,clientUuid:crypto.randomUUID()}),onSuccess:async()=>{reset();await refresh();},onError:e=>setFormError(e instanceof Error?e.message:'ثبت یادآور انجام نشد.')});
 const update=useMutation({mutationFn:(v:{id:string;patch:{title:string;notes:string|null;dueAt:string|null;priority:CloudflareReminderRecord['priority'];visibility:CloudflareReminderRecord['visibility'];allDay:boolean}})=>cloudflareRemindersApi.update(v.id,v.patch),onSuccess:async()=>{reset();await refresh();},onError:e=>setFormError(e instanceof Error?e.message:'ویرایش یادآور انجام نشد.')});
 const status=useMutation({mutationFn:(v:{id:string;status:'open'|'done'})=>cloudflareRemindersApi.update(v.id,{status:v.status}),onSuccess:refresh});
 const remove=useMutation({mutationFn:(id:string)=>cloudflareRemindersApi.remove(id),onSuccess:refresh});
 const edit=(item:CloudflareReminderRecord)=>{if(composerDraftKey)void removeDraftValue(composerDraftKey);setEditing(item);setQuickShipment(item.shipment_id?{id:item.shipment_id,label:'محمولهٔ پیوندشده',caseId:item.case_id,billOfLadingNo:null}:null);setTitle(item.title);setNotes(item.notes||'');setDueAt(item.due_at?new Date(item.due_at):new Date(Date.now()+3600000));setAllDay(item.all_day===1);setPriority(item.priority);setVisibility(item.visibility);setFormError('');window.scrollTo({top:0,behavior:'smooth'});};
 const submit=(event:React.FormEvent)=>{event.preventDefault();setFormError('');if(!title.trim()){setFormError('عنوان یادآور را وارد کنید.');return;}
   if(editing)update.mutate({id:editing.id,patch:{title:title.trim(),notes:notes.trim()||null,dueAt:dueAt.toISOString(),priority,visibility,allDay}});
   else create.mutate();
 };
 const summary=stats.data?.summary,items=list.data?.items||[],saving=create.isPending||update.isPending;
 return <main dir="rtl" className="reminders-page reminders-app-standalone reminders-timeline-screen min-h-screen bg-[var(--bg)] text-[var(--text)] p-4 md:p-6"><div className="mx-auto max-w-5xl">
  <header className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><div className="text-xs app-muted">CUSTOMS OS / D1</div><h1 className="mt-1 flex items-center gap-2 text-2xl font-black"><Bell size={22}/> یادآورهای عملیاتی</h1><p className="mt-1 text-xs app-muted">ذخیره و بازیابی از Cloudflare Worker و D1 انجام می‌شود.</p></div>
   <button type="button" onClick={()=>void refresh()} disabled={list.isFetching||stats.isFetching} className="inline-flex min-h-11 items-center gap-2 rounded-xl border app-border px-3"><RefreshCw size={16}/> بازخوانی</button></header>
  <div className="reminders-timeline-actions mb-3 flex justify-end">
   <button type="button" onClick={()=>setSearchPanelVisible(v=>!v)} className="min-h-10 rounded-xl border app-border px-3 text-sm">جست‌وجوی یادآور</button>
  </div>
  {searchPanelVisible&&<div className={'reminders-timeline-search-shell '+(searchPanelVisible?'is-open':'is-closing')}>
   <input ref={searchInputRef} value={search} onChange={e=>setSearch(e.target.value)} aria-label="جست‌وجوی یادآور" placeholder="عنوان یا توضیحات…" className="min-h-11 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3"/>
   <div className="mt-2 flex gap-2">
    <button type="button" onClick={()=>setSearch('')} aria-label="پاک‌کردن جست‌وجو" className="min-h-10 rounded-lg border app-border px-3 text-xs">پاک‌کردن</button>
    <button type="button" onClick={()=>{setSearchPanelVisible(false);setSearch('');}} aria-label="بستن جست‌وجو" className="min-h-10 rounded-lg border app-border px-3 text-xs">بستن</button>
   </div>
  </div>}
    <section className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{[['باز',summary?.open??'—'],['امروز',summary?.today??'—'],['معوق',summary?.overdue??'—'],['انجام‌شده',summary?.done??'—']].map(([label,count])=><div key={String(label)} className="rounded-2xl border app-border bg-[var(--surface)] p-3"><div className="text-2xl font-black tabular-nums">{count}</div><div className="text-xs app-muted">{label}</div></div>)}</section>
  <form onSubmit={submit} className="mb-5 rounded-2xl border app-border bg-[var(--surface)] p-4">
   <div className="mb-3 flex items-center justify-between"><h2 className="font-black">{editing?'ویرایش یادآور':'یادآور جدید'}</h2>{editing&&<button type="button" onClick={reset} className="min-h-10 rounded-lg border app-border px-3 text-xs">لغو ویرایش</button>}</div>
   <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={240} required placeholder="عنوان یادآور" className="min-h-12 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3"/>
   <textarea value={notes} onChange={e=>setNotes(e.target.value)} maxLength={5000} rows={2} placeholder="توضیحات (اختیاری)" className="mt-2 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3"/>
   <details open={Boolean(quickShipmentSearch||quickShipment)} className="mt-3 rounded-xl border app-border bg-[var(--surface-2)] p-2.5">
    <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 text-sm font-bold"><Users size={16}/><span>اتصال به محموله</span><span className="mr-auto max-w-[55%] truncate app-muted font-normal">{quickShipment?quickShipment.label:'انتخاب محموله (اختیاری)'}</span></summary>
    <div className="mt-2">
     {quickShipment?<div className="flex items-center gap-2 rounded-xl border app-border bg-[var(--surface)] p-3">
      <CheckCircle2 size={18}/><span className="min-w-0 flex-1 text-sm"><strong className="block truncate">{quickShipment.label}</strong>{quickShipment.billOfLadingNo&&<small className="block app-muted">شماره بارنامه: {quickShipment.billOfLadingNo}</small>}{editing&&<small className="block app-muted">پیوند فعلی حفظ می‌شود</small>}</span>
      <button type="button" disabled={Boolean(editing)} onClick={()=>{setQuickShipment(null);setQuickShipmentError('');}} aria-label="حذف پیوند محموله" className="grid min-h-10 min-w-10 place-items-center rounded-lg border app-border disabled:opacity-40"><X size={15}/></button>
     </div>:<input value={quickShipmentSearch} onChange={e=>setQuickShipmentSearch(e.target.value)} aria-label="جستجوی محموله برای یادآور" placeholder="نام محموله یا شماره بارنامه (حداقل ۲ نویسه)" className="min-h-11 w-full rounded-xl border app-border bg-[var(--surface)] px-3 text-sm"/>}
     {quickShipmentBusy&&<div className="mt-2 text-xs app-muted">در حال جستجوی محموله…</div>}
     {quickShipmentError&&<p role="alert" className="mt-2 text-xs text-red-600">{quickShipmentError}</p>}
     {!quickShipment&&quickShipmentResults.length>0&&<div className="mt-2 max-h-56 space-y-2 overflow-y-auto overscroll-contain">{quickShipmentResults.map(item=><button type="button" key={item.id} onClick={()=>{setQuickShipment(item);setQuickShipmentSearch('');setQuickShipmentResults([]);setQuickShipmentError('');}} className="flex min-h-12 w-full items-center gap-3 rounded-xl border app-border bg-[var(--surface)] p-3 text-right">
      <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{item.label}</strong>{item.billOfLadingNo&&<small className="block app-muted">شماره بارنامه: {item.billOfLadingNo}</small>}</span><Plus size={16}/>
     </button>)}</div>}
     {!quickShipment&&quickShipmentSearch.trim().length>=2&&!quickShipmentBusy&&!quickShipmentError&&!quickShipmentResults.length&&<div className="mt-2 rounded-xl border app-border p-3 text-xs app-muted">محموله‌ای با این عبارت پیدا نشد.</div>}
    </div>
   </details>
   <div className="mt-3 grid gap-2 sm:grid-cols-3">
    <button type="button" onClick={()=>setPicker(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] px-3 text-sm"><CalendarClock size={16}/>{formatJalaliDateTime(dueAt)}</button>
    <select value={priority} onChange={e=>setPriority(e.target.value as CloudflareReminderRecord['priority'])} className="min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="low">اولویت کم</option><option value="normal">اولویت عادی</option><option value="high">اولویت زیاد</option><option value="urgent">فوری</option></select>
    <select value={visibility} onChange={e=>setVisibility(e.target.value as CloudflareReminderRecord['visibility'])} className="min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="private">خصوصی</option><option value="team">مشترک سازمانی</option></select>
   </div>
   <label className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={allDay} onChange={e=>setAllDay(e.target.checked)}/> یادآور تمام‌روز</label>
   {draftStatus==='error'&&<p role="alert" className="mt-2 text-xs text-red-600">ذخیره پیش‌نویس در حافظهٔ دستگاه ناموفق بود؛ متن فرم را از صفحه خارج نکنید.</p>}
   {formError&&<p role="alert" className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">{formError}</p>}
   <button type="submit" disabled={saving||Boolean(composerDraftKey&&draftLoadedKey!==composerDraftKey)} className="mt-3 min-h-12 w-full rounded-xl bg-[var(--primary)] px-4 font-black text-white disabled:opacity-60">{saving?'در حال ذخیره در D1…':editing?'ذخیره ویرایش':<><Plus className="ml-1 inline" size={16}/> ثبت یادآور</>}</button>
  </form>
  <div className="mb-3 flex gap-2">{([['open','باز'],['done','انجام‌شده'],['all','همه']] as const).map(([v,label])=><button type="button" key={v} onClick={()=>setFilter(v)} aria-pressed={filter===v} className={'min-h-10 rounded-xl border px-4 text-sm '+(filter===v?'border-[var(--primary)] bg-[var(--primary)]/10 font-bold':'app-border')}>{label}</button>)}</div>
  {list.isError&&<p role="alert" aria-live="assertive" className="reminders-timeline-error mb-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm">بارگذاری یادآورها ناموفق بود: {list.error instanceof Error?list.error.message:'خطای نامشخص'}</p>}
  {status.isError&&<p role="alert" className="mb-3 text-sm text-red-600">تغییر وضعیت یادآور انجام نشد.</p>}
  {remove.isError&&<p role="alert" className="mb-3 text-sm text-red-600">حذف یادآور انجام نشد.</p>}
  <section aria-busy={list.isPending||stats.isPending} className="space-y-2">{list.isPending&&<div className="rounded-xl border app-border p-4 text-sm app-muted"><span className="reminders-count-loading" aria-label="در حال بارگذاری یادآورها">در حال دریافت از D1…</span></div>}
   {!list.isPending&&!list.isError&&!items.length&&<div role="status" aria-live="polite" className="reminders-empty-state reminders-timeline-empty rounded-xl border app-border bg-[var(--surface)] p-6 text-center text-sm app-muted">یادآوری در این فهرست ثبت نشده است.</div>}
   {items.map(item=><article key={item.id} className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex items-start gap-3">
    <button type="button" disabled={status.isPending} onClick={()=>status.mutate({id:item.id,status:item.status==='done'?'open':'done'})} aria-label={item.status==='done'?'بازکردن دوباره':'تکمیل یادآور'} className="mt-1 grid min-h-9 min-w-9 place-items-center rounded-lg border app-border">{item.status==='done'?<CheckCircle2 size={18}/>:<Circle size={18}/>}</button>
    <div className="min-w-0 flex-1"><div className={'font-bold '+(item.status==='done'?'line-through app-muted':'')}>{item.title}</div>{item.notes&&<p className="mt-1 whitespace-pre-wrap text-sm app-muted">{item.notes}</p>}
     <div className="mt-2 flex flex-wrap gap-2 text-xs app-muted">{item.due_at&&<span>{formatJalaliDateTime(new Date(item.due_at))}</span>}<span>{item.visibility==='team'?'مشترک سازمانی':'خصوصی'}</span><span>{item.priority==='urgent'?'فوری':item.priority==='high'?'اولویت زیاد':item.priority==='low'?'اولویت کم':'عادی'}</span></div></div>
    <div className="flex gap-1"><button type="button" onClick={()=>edit(item)} aria-label="ویرایش" className="grid min-h-9 min-w-9 place-items-center rounded-lg border app-border"><Pencil size={15}/></button>
     <button type="button" disabled={remove.isPending} onClick={()=>{if(window.confirm('این یادآور از فهرست فعال حذف شود؟'))remove.mutate(item.id);}} aria-label="حذف یادآور" className="grid min-h-9 min-w-9 place-items-center rounded-lg border app-border"><Trash2 size={15}/></button></div>
   </div></article>)}
  </section>
  <p className="mt-5 text-xs app-muted">ثبت، ویرایش، تکمیل و حذف منطقی در D1 فعال است. اعلان Push، تکرار خودکار و واگذاری مسئول هنوز به API منتقل نشده و فعال نیست.</p>
 </div>{picker&&<JalaliDateTimePicker value={dueAt} onChange={setDueAt} allDay={allDay} onAllDayChange={setAllDay} onClose={()=>setPicker(false)} onApply={()=>setPicker(false)}/>}</main>;
};
export default RemindersPage;
