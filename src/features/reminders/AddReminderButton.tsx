import React,{useState} from 'react';
import {Bell,CalendarDays,X} from 'lucide-react';
import {useQueryClient} from '@tanstack/react-query';
import {JalaliDateTimePicker} from './JalaliDateTimePicker';
import {formatJalaliDateTime} from '../../lib/jalali';
import {cloudflareRemindersApi} from '../../lib/cloudflareReminders';
type Props={entityType:'customs_documents'|'shipment_documents'|'documents'|'shipments'|'cases'|'finance_invoices'|'clients';entityId:string;defaultTitle:string};
const kindFor=(type:Props['entityType'])=>type==='customs_documents'||type==='shipment_documents'||type==='documents'?'document' as const:type==='finance_invoices'?'finance' as const:type==='shipments'?'shipment' as const:'other' as const;
export const AddReminderButton:React.FC<Props>=({entityType,entityId,defaultTitle})=>{
 const qc=useQueryClient();const [open,setOpen]=useState(false),[title,setTitle]=useState(defaultTitle);
 const [dueAt,setDueAt]=useState(()=>new Date(Date.now()+3600000)),[allDay,setAllDay]=useState(false),[picker,setPicker]=useState(false);
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const save=async()=>{if(!title.trim()||!entityId){setError('عنوان یادآور و شناسه رکورد لازم است.');return;}setSaving(true);setError('');
  try{await cloudflareRemindersApi.create({title:title.trim(),dueAt:dueAt.toISOString(),kind:kindFor(entityType),entityType,entityId,visibility:'private',allDay,clientUuid:crypto.randomUUID()});
   await qc.invalidateQueries({queryKey:['cloudflare-reminders']});await qc.invalidateQueries({queryKey:['cloudflare-reminders-summary']});setOpen(false);
  }catch(e){setError(e instanceof Error?e.message:'ثبت یادآور انجام نشد.');}finally{setSaving(false);}
 };
 return <><button type="button" onClick={()=>{setError('');setOpen(true);}} aria-label="افزودن یادآور" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border app-border bg-[var(--surface-2)]"><Bell size={16}/></button>
 {open&&<div className="fixed inset-0 z-[180] flex items-end justify-center bg-black/55 md:items-center" dir="rtl"><div className="w-full rounded-t-[28px] border app-border bg-[var(--surface)] p-4 pb-[calc(18px+env(safe-area-inset-bottom))] md:max-w-md md:rounded-[28px]">
  <div className="mb-3 flex items-center justify-between"><b>افزودن یادآور</b><button type="button" onClick={()=>setOpen(false)} aria-label="بستن" className="min-h-11 min-w-11 rounded-xl border app-border"><X size={17}/></button></div>
  <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={240} className="min-h-12 w-full rounded-xl border app-border bg-[var(--surface-2)] px-3"/>
  <button type="button" onClick={()=>setPicker(true)} className="mt-3 flex min-h-12 w-full items-center gap-2 rounded-xl border app-border bg-[var(--surface-2)] px-3 text-right"><CalendarDays size={16}/><span className="flex-1">{formatJalaliDateTime(dueAt)}</span></button>
  {error&&<p role="alert" className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
  <button type="button" disabled={saving} onClick={()=>void save()} className="mt-3 min-h-12 w-full rounded-xl bg-[var(--primary)] font-black text-white disabled:opacity-60">{saving?'در حال ثبت در D1…':'ثبت یادآور'}</button>
 </div></div>}
 {picker&&<JalaliDateTimePicker value={dueAt} onChange={setDueAt} allDay={allDay} onAllDayChange={setAllDay} onClose={()=>setPicker(false)} onApply={()=>setPicker(false)}/>}
 </>;
};
