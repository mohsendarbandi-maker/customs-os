import React,{useMemo} from 'react';
import {Link} from 'react-router-dom';
import {AlertCircle,ArrowLeft,Bell} from 'lucide-react';
import {useQuery} from '@tanstack/react-query';
import {useAuth} from '../../context/AuthContext';
import {addJalaliDays,startOfTehranDay} from '../../lib/jalali';
import {cloudflareRemindersApi} from '../../lib/cloudflareReminders';
export const RemindersHomeCard:React.FC=()=>{
 const {profile}=useAuth();const start=useMemo(()=>startOfTehranDay(),[]),end=useMemo(()=>addJalaliDays(start,1),[start]);
 const range=useMemo(()=>({start:start.toISOString(),end:end.toISOString()}),[start,end]);
 const query=useQuery({queryKey:['cloudflare-reminders-home-card',profile?.organization_id,range.start,range.end],enabled:Boolean(profile?.organization_id),staleTime:30000,queryFn:()=>cloudflareRemindersApi.summary(range)});
 const summary=query.data?.summary;
 return <section className="mt-3 rounded-3xl border app-border bg-[var(--surface)] p-4"><div className="flex items-center justify-between gap-2">
  <div className="flex items-center gap-2"><div className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--primary)]/10"><Bell size={18}/></div><div><h2 className="text-sm font-black">یادآورها</h2><p className="mt-1 text-[10px] app-muted">اطلاعات از Cloudflare D1</p></div></div>
  <Link to="/reminders" className="inline-flex min-h-11 items-center gap-1 rounded-xl border app-border px-3 text-xs font-bold">مشاهده<ArrowLeft size={14}/></Link>
 </div>{query.isError&&<p role="alert" className="mt-3 text-xs text-red-600">دریافت خلاصه یادآورها ناموفق بود.</p>}
 <div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-2xl bg-[var(--surface-2)] p-3"><div className="text-2xl font-black">{summary?.today??'—'}</div><div className="text-[10px] app-muted">امروز</div></div>
 <div className="rounded-2xl bg-red-500/10 p-3"><div className="flex items-center gap-1 text-2xl font-black">{summary?.overdue??'—'}<AlertCircle size={15}/></div><div className="text-[10px] app-muted">معوق</div></div></div></section>;
};
