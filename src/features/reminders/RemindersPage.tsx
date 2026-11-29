import React,{useEffect,useMemo,useRef,useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {Bell,CalendarClock,CheckCircle2,Circle,Pencil,Plus,RefreshCw,Trash2} from 'lucide-react';
import {useAuth} from '../../context/AuthContext';
import {addJalaliDays,formatJalaliDateTime,startOfTehranDay} from '../../lib/jalali';
import {JalaliDateTimePicker} from './JalaliDateTimePicker';
import {cloudflareRemindersApi,type CloudflareReminderRecord} from '../../lib/cloudflareReminders';
type Filter='open'|'done'|'all';
export const RemindersPage:React.FC=()=>{
 const {profile}=useAuth();const qc=useQueryClient();
 const [filter,setFilter]=useState<Filter>('open'),[title,setTitle]=useState(''),[notes,setNotes]=useState('');
 const [dueAt,setDueAt]=useState(()=>new Date(Date.now()+3600000)),[allDay,setAllDay]=useState(false);
 const [priority,setPriority]=useState<CloudflareReminderRecord['priority']>('normal');
 const [visibility,setVisibility]=useState<CloudflareReminderRecord['visibility']>('private');
 const [picker,setPicker]=useState(false),[editing,setEditing]=useState<CloudflareReminderRecord|null>(null),[formError,setFormError]=useState('');
 const [searchPanelVisible,setSearchPanelVisible]=useState(false),[search,setSearch]=useState('');
 const searchInputRef=useRef<HTMLInputElement|null>(null);
 const start=useMemo(()=>startOfTehranDay(),[]),end=useMemo(()=>addJalaliDays(start,1),[start]);
 const range=useMemo(()=>({start:start.toISOString(),end:end.toISOString()}),[start,end]);
 const list=useQuery({queryKey:['cloudflare-reminders',profile?.organization_id,filter,search],enabled:Boolean(profile?.organization_id),staleTime:15000,queryFn:()=>cloudflareRemindersApi.list({filter,search,limit:100})});
 useEffect(()=>{if(searchPanelVisible)searchInputRef.current?.focus();},[searchPanelVisible]);
 const stats=useQuery({queryKey:['cloudflare-reminders-summary',profile?.organization_id,range.start,range.end],enabled:Boolean(profile?.organization_id),staleTime:15000,queryFn:()=>cloudflareRemindersApi.summary(range)});
 const refresh=async()=>{await Promise.all([
   qc.invalidateQueries({queryKey:['cloudflare-reminders']}),qc.invalidateQueries({queryKey:['cloudflare-reminders-summary']}),
 ]);};
 const reset=()=>{setEditing(null);setTitle('');setNotes('');setDueAt(new Date(Date.now()+3600000));setAllDay(false);setPriority('normal');setVisibility('private');setFormError('');};
 const create=useMutation({mutationFn:()=>cloudflareRemindersApi.create({title,notes:notes.trim()||null,dueAt:dueAt.toISOString(),priority,kind:'other',visibility,allDay,clientUuid:crypto.randomUUID()}),onSuccess:async()=>{reset();await refresh();},onError:e=>setFormError(e instanceof Error?e.message:'ثبت یادآور انجام نشد.')});
 const update=useMutation({mutationFn:(v:{id:string;patch:{title:string;notes:string|null;dueAt:string|null;priority:CloudflareReminderRecord['priority'];visibility:CloudflareReminderRecord['visibility'];allDay:boolean}})=>cloudflareRemindersApi.update(v.id,v.patch),onSuccess:async()=>{reset();await refresh();},onError:e=>setFormError(e instanceof Error?e.message:'ویرایش یادآور انجام نشد.')});
 const status=useMutation({mutationFn:(v:{id:string;status:'open'|'done'})=>cloudflareRemindersApi.update(v.id,{status:v.status}),onSuccess:refresh});
 const remove=useMutation({mutationFn:(id:string)=>cloudflareRemindersApi.remove(id),onSuccess:refresh});
 const edit=(item:CloudflareReminderRecord)=>{setEditing(item);setTitle(item.title);setNotes(item.notes||'');setDueAt(item.due_at?new Date(item.due_at):new Date(Date.now()+3600000));setAllDay(item.all_day===1);setPriority(item.priority);setVisibility(item.visibility);setFormError('');window.scrollTo({top:0,behavior:'smooth'});};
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
   <div className="mt-3 grid gap-2 sm:grid-cols-3">
    <button type="button" onClick={()=>setPicker(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] px-3 text-sm"><CalendarClock size={16}/>{formatJalaliDateTime(dueAt)}</button>
    <select value={priority} onChange={e=>setPriority(e.target.value as CloudflareReminderRecord['priority'])} className="min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="low">اولویت کم</option><option value="normal">اولویت عادی</option><option value="high">اولویت زیاد</option><option value="urgent">فوری</option></select>
    <select value={visibility} onChange={e=>setVisibility(e.target.value as CloudflareReminderRecord['visibility'])} className="min-h-11 rounded-xl border app-border bg-[var(--surface-2)] px-3"><option value="private">خصوصی</option><option value="team">مشترک سازمانی</option></select>
   </div>
   <label className="mt-3 inline-flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={allDay} onChange={e=>setAllDay(e.target.checked)}/> یادآور تمام‌روز</label>
   {formError&&<p role="alert" className="mt-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">{formError}</p>}
   <button type="submit" disabled={saving} className="mt-3 min-h-12 w-full rounded-xl bg-[var(--primary)] px-4 font-black text-white disabled:opacity-60">{saving?'در حال ذخیره در D1…':editing?'ذخیره ویرایش':<><Plus className="ml-1 inline" size={16}/> ثبت یادآور</>}</button>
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
