import React,{useEffect,useMemo,useState} from 'react';
import {CalendarDays} from 'lucide-react';

const formatter=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{year:'numeric',month:'numeric',day:'numeric'});
type Parts={year:number;month:number;day:number};
const digits=(v:string)=>String(v||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const parts=(date:Date):Parts=>{const p=formatter.formatToParts(date);const get=(k:string)=>Number(p.find(x=>x.type===k)?.value||0);return{year:get('year'),month:get('month'),day:get('day')}};
const parse=(v:string):Parts|null=>{const m=digits(v).trim().match(/^(\d{3,4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);if(!m)return null;const p={year:+m[1],month:+m[2],day:+m[3]};return p.year>=1200&&p.year<=1600&&p.month>=1&&p.month<=12&&p.day>=1&&p.day<=31?p:null};
const fmt=(p:Parts)=>String(p.year)+'/'+String(p.month).padStart(2,'0')+'/'+String(p.day).padStart(2,'0');
const monthStart=(year:number,month:number)=>{const d=new Date(year+621,2,1,12);for(let i=0;i<370;i++){const p=parts(d);if(p.year===year&&p.month===month&&p.day===1)return d;d.setDate(d.getDate()+1)}return null};
export const jalaliToIso=(value:string):string|null=>{const p=parse(value);if(!p)return null;const first=monthStart(p.year,p.month);if(!first)return null;const d=new Date(first.getFullYear(),first.getMonth(),first.getDate()+p.day-1,12);const actual=parts(d);if(actual.year!==p.year||actual.month!==p.month||actual.day!==p.day)return null;return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
export const isoToJalali=(value:unknown):string=>{const raw=String(value??'').trim();const legacy=parse(raw);if(legacy)return fmt(legacy);const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})/);if(!m)return'';const d=new Date(+m[1],+m[2]-1,+m[3],12);return fmt(parts(d))};
const months=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const weekdays=['ش','ی','د','س','چ','پ','ج'];
const fa=(v:number)=>String(v).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[+d]);
export const JalaliDateField:React.FC<{value:string;onChange:(v:string)=>void;label:string;className?:string}> = ({value,onChange,label,className=''})=>{
 const initial=parse(value)||parts(new Date());const[open,setOpen]=useState(false);const[view,setView]=useState({year:initial.year,month:initial.month});
 useEffect(()=>{if(open){const p=parse(value);if(p)setView({year:p.year,month:p.month})}},[open,value]);
 const days=useMemo(()=>{const first=monthStart(view.year,view.month);if(!first)return[];const offset=(first.getDay()+1)%7;const start=new Date(first.getFullYear(),first.getMonth(),first.getDate()-offset,12);return Array.from({length:42},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i,12))},[view.year,view.month]);
 const selected=parse(value);const move=(delta:number)=>setView(prev=>{let m=prev.month+delta,y=prev.year;if(m<1){m=12;y--}if(m>12){m=1;y++}return{year:y,month:m}});
 return <div className={'relative flex min-w-0 gap-2 '+className}>
  <input aria-label={label} value={value.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[+d])} onChange={e=>onChange(digits(e.target.value).replace(/[-.]/g,'/'))} placeholder="۱۴۰۵/۰۱/۰۱" className="w-full min-w-0 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/>
  <button type="button" aria-label={'انتخاب '+label+' از تقویم شمسی'} onClick={()=>setOpen(v=>!v)} className="shrink-0 rounded-xl border app-border bg-[var(--surface-2)] px-3"><CalendarDays size={18}/></button>
  {open&&<div dir="rtl" className="jalali-date-popover absolute right-0 top-full z-[80] mt-2 w-72 max-w-[85vw] rounded-2xl border app-border bg-[var(--surface)] p-3 shadow-2xl" role="dialog" aria-label={'تقویم شمسی '+label}>
   <div className="mb-3 flex items-center justify-between gap-2"><button type="button" onClick={()=>move(-1)} className="rounded-lg border app-border px-3 py-1.5">‹</button><b className="text-sm">{months[view.month-1]} {fa(view.year)}</b><button type="button" onClick={()=>move(1)} className="rounded-lg border app-border px-3 py-1.5">›</button></div>
   <div className="jalali-cal-grid jalali-date-weekdays" style={{display:'grid',direction:'rtl',gridTemplateColumns:'repeat(7,minmax(0,1fr))',gap:4,width:'100%'}}>{weekdays.map((d,i)=><span key={d+i} style={{display:'block',minWidth:0,textAlign:'center',whiteSpace:'nowrap',lineHeight:'24px'}} className="py-1 text-xs app-muted">{d}</span>)}</div>
   <div className="jalali-cal-grid jalali-date-days" style={{display:'grid',direction:'rtl',gridTemplateColumns:'repeat(7,minmax(0,1fr))',gap:4,width:'100%'}}>{days.map(date=>{const p=parts(date),current=p.year===view.year&&p.month===view.month,chosen=!!selected&&p.year===selected.year&&p.month===selected.month&&p.day===selected.day,today=date.toDateString()===new Date().toDateString();return <button key={date.toISOString()} type="button" aria-label={`${fa(p.year)}/${fa(p.month)}/${fa(p.day)}`} aria-pressed={chosen} onClick={()=>{onChange(fmt(p));setOpen(false)}} style={{display:'grid',placeItems:'center',width:'100%',minWidth:0,height:36,minHeight:36,padding:0,lineHeight:1,whiteSpace:'nowrap',textAlign:'center'}} className={'rounded-lg text-sm '+(chosen?'bg-[var(--primary)] text-white font-bold':current?'hover:bg-[var(--surface-2)]':'app-muted opacity-40')+(today&&!chosen?' border border-[var(--primary)]':'')}>{fa(p.day)}</button>})}</div>
   <div className="mt-3 flex justify-between"><button type="button" onClick={()=>{onChange('');setOpen(false)}} className="text-xs app-muted underline">پاک کردن تاریخ</button><button type="button" onClick={()=>{onChange(fmt(parts(new Date())));setOpen(false)}} className="text-xs font-bold text-[var(--primary)]">امروز</button></div>
  </div>}
 </div>
};
