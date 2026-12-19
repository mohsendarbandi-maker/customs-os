import React,{useCallback,useEffect,useState}from'react';

type MessengerConnection={id:string;platform:'telegram'|'bale';external_account_id:string;display_name:string;enabled:number;created_at:string};
type MessengerChat={id:string;connection_id:string;external_chat_id:string;chat_type:string;purpose:string;display_name:string|null;enabled:number};
type MessengerHealth={ok:boolean;port?:string;secrets?:{telegramAccess:boolean;telegramWebhook:boolean;baleAccess:boolean;baleWebhook:boolean};error?:string};

const platformLabel=(platform:string)=>platform==='telegram'?'تلگرام':'بله';
const apiError=async(response:Response)=>{const body=await response.json().catch(()=>({}));return String(body.message||body.error||('HTTP '+response.status))};

export const MessengerSettingsPanel:React.FC=()=>{
 const[health,setHealth]=useState<MessengerHealth|null>(null);
 const[connections,setConnections]=useState<MessengerConnection[]>([]);
 const[chats,setChats]=useState<MessengerChat[]>([]);
 const[busy,setBusy]=useState('');
 const[status,setStatus]=useState('');
 const[displayName,setDisplayName]=useState('Customs OS');
 const[archiveChatId,setArchiveChatId]=useState('');
 const[archiveName,setArchiveName]=useState('آرشیو تلگرام');
 const[archiveChatType,setArchiveChatType]=useState<'channel'|'group'>('channel');
 const[archiveConnection,setArchiveConnection]=useState('');
 const load=useCallback(async()=>{
  setBusy('load');setStatus('در حال بررسی اتصال Cloudflare و تنظیمات پیام‌رسان…');
  try{
   const h=await fetch('/api/messenger/health',{credentials:'same-origin',cache:'no-store'});
   const hp=await h.json().catch(()=>({}));
   if(!h.ok||!hp.ok)throw new Error(await apiError(h));
   const c=await fetch('/api/messenger/connections',{credentials:'same-origin',cache:'no-store'});
   const cp=await c.json().catch(()=>({}));
   if(!c.ok||!cp.ok)throw new Error(await apiError(c));
   const ch=await fetch('/api/messenger/chats',{credentials:'same-origin',cache:'no-store'});
   const chp=await ch.json().catch(()=>({}));
   if(!ch.ok||!chp.ok)throw new Error(await apiError(ch));
   setHealth(hp);setConnections(Array.isArray(cp.connections)?cp.connections:[]);
   setChats(Array.isArray(chp.chats)?chp.chats:[]);
   setArchiveConnection((previous:string)=>previous||String(cp.connections?.find((x:MessengerConnection)=>x.platform==='telegram')?.id||''));
   setStatus('درگاه پیام‌رسان Cloudflare پاسخ می‌دهد.');
  }catch(error){setStatus(error instanceof Error?error.message:'بررسی اتصال ناموفق بود.')}
  finally{setBusy('')}
 },[]);
 useEffect(()=>{void load()},[load]);
 const addConnection=async(platform:'telegram'|'bale')=>{
  setBusy('add-'+platform);setStatus('در حال اعتبارسنجی توکن ربات از طریق API رسمی…');
  try{
   const response=await fetch('/api/messenger/connections',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({platform,displayName:displayName.trim()})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok||!body.ok)throw new Error(body.error||'ثبت اتصال ناموفق بود.');
   setStatus('اتصال '+platformLabel(platform)+' با موفقیت ثبت شد.');
   await load();
  }catch(error){setStatus(error instanceof Error?error.message:'ثبت اتصال ناموفق بود.');}
  finally{setBusy('')}
 };
 const testTelegramBot=async()=>{
  setBusy('test-telegram');setStatus('در حال تست ربات تلگرام با توکن امن Worker…');
  try{
   const existing=connections.find(connection=>connection.platform==='telegram');
   if(existing){
    const response=await fetch('/api/messenger/connections/'+encodeURIComponent(existing.id)+'/test',{method:'POST',credentials:'same-origin'});
    const body=await response.json().catch(()=>({}));
    if(!response.ok||!body.ok)throw new Error(body.error||'تست ربات ناموفق بود.');
    setStatus('اتصال برقرار است؛ ربات '+String(body.account?.username||body.account?.id||'')+' پاسخ داد.');
   }else{
    const response=await fetch('/api/messenger/connections',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({platform:'telegram',displayName:displayName.trim()||'Customs OS'})});
    const body=await response.json().catch(()=>({}));
    if(!response.ok||!body.ok)throw new Error(body.providerError||body.error||'تست ربات ناموفق بود.');
    setStatus('توکن معتبر است؛ ربات '+String(body.account?.username||body.account?.id||'')+' تست و اتصال آن ثبت شد.');
    await load();
   }
  }catch(error){setStatus(error instanceof Error?error.message:'تست ربات ناموفق بود.')}
  finally{setBusy('')}
 };
 const runConnectionAction=async(connection:MessengerConnection,action:'test'|'register-webhook')=>{
  setBusy(action+connection.id);setStatus(action==='test'?'در حال تست ربات…':'در حال ثبت Webhook…');
  try{
   const response=await fetch('/api/messenger/connections/'+encodeURIComponent(connection.id)+'/'+(action==='test'?'test':'register-webhook'),{method:'POST',credentials:'same-origin'});
   const body=await response.json().catch(()=>({}));
   if(!response.ok||!body.ok)throw new Error(body.error||'عملیات ناموفق بود.');
   setStatus(action==='test'?'اتصال برقرار است؛ ربات '+String(body.account?.username||body.account?.id||'')+' پاسخ داد.':'Webhook با موفقیت در سرویس پیام‌رسان ثبت شد.');
  }catch(error){setStatus(error instanceof Error?error.message:'عملیات ناموفق بود.')}
  finally{setBusy('')}
 };
 const addArchiveChat=async()=>{
  if(!archiveConnection||!archiveChatId.trim())return;
  setBusy('archive');setStatus('در حال ثبت مقصد آرشیو…');
  try{
   const response=await fetch('/api/messenger/chats',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId:archiveConnection,externalChatId:archiveChatId.trim(),displayName:archiveName.trim()||'آرشیو تلگرام',purpose:'file_archive',chatType:archiveChatType})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok||!body.ok)throw new Error(body.error||'ثبت مقصد آرشیو ناموفق بود.');
   setStatus('مقصد آرشیو تلگرام ثبت شد.');setArchiveChatId('');
  }catch(error){setStatus(error instanceof Error?error.message:'ثبت مقصد آرشیو ناموفق بود.')}
  finally{setBusy('')}
 };
 return <section className="space-y-4" dir="rtl">
  <div className="rounded-2xl border app-border bg-[var(--surface)] p-5">
   <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-black">اتصال پیام‌رسان‌ها</h2><p className="mt-1 text-xs app-muted">مدیریت ربات، تست توکن، ثبت Webhook و مقصد آرشیو فایل‌ها از طریق Cloudflare Worker.</p></div><button type="button" onClick={()=>void load()} disabled={!!busy} className="rounded-xl border app-border px-4 py-2 text-xs font-bold">{busy==='load'?'در حال بررسی…':'بررسی مجدد اتصال'}</button></div>
   {status&&<div role="status" className="mt-4 rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm">{status}</div>}
   {health&&<div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
    <div className="rounded-xl bg-[var(--surface-2)] p-3">توکن تلگرام: <b className={health.secrets?.telegramAccess?'text-emerald-500':'text-amber-500'}>{health.secrets?.telegramAccess?'تنظیم شده':'تنظیم نشده'}</b></div>
    <div className="rounded-xl bg-[var(--surface-2)] p-3">Secret وب‌هوک تلگرام: <b className={health.secrets?.telegramWebhook?'text-emerald-500':'text-amber-500'}>{health.secrets?.telegramWebhook?'تنظیم شده':'تنظیم نشده'}</b></div>
    <div className="rounded-xl bg-[var(--surface-2)] p-3">توکن بله: <b className={health.secrets?.baleAccess?'text-emerald-500':'text-amber-500'}>{health.secrets?.baleAccess?'تنظیم شده':'تنظیم نشده'}</b></div>
    <div className="rounded-xl bg-[var(--surface-2)] p-3">Secret وب‌هوک بله: <b className={health.secrets?.baleWebhook?'text-emerald-500':'text-amber-500'}>{health.secrets?.baleWebhook?'تنظیم شده':'تنظیم نشده'}</b></div>
   </div>}
  </div>
  <div className="rounded-2xl border app-border bg-[var(--surface)] p-5">
   <h3 className="font-black">اتصال ربات</h3><p className="mt-1 text-xs app-muted">توکن‌ها فقط از Secretهای Worker خوانده می‌شوند و در مرورگر یا D1 ذخیره نمی‌شوند.</p>
   <label className="mt-3 block text-xs app-muted">نام نمایشی ربات<input value={displayName} onChange={e=>setDisplayName(e.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/></label>
   <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={()=>void testTelegramBot()} className="rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white">{busy==='test-telegram'?'در حال تست…':'تست ربات تلگرام'}</button><button type="button" disabled={!!busy} onClick={()=>void addConnection('telegram')} className="rounded-xl border app-border px-4 py-2.5 text-sm font-bold">ثبت اتصال تلگرام</button><button type="button" disabled={!!busy} onClick={()=>void addConnection('bale')} className="rounded-xl border app-border px-4 py-2.5 text-sm font-bold">اعتبارسنجی و ثبت بله</button></div>
   <div className="mt-4 space-y-2">{connections.map(connection=><div key={connection.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)] p-3"><div><b className="text-sm">{connection.display_name||platformLabel(connection.platform)}</b><div className="mt-1 text-xs app-muted">{platformLabel(connection.platform)} · <span dir="ltr">{connection.external_account_id}</span> · {connection.enabled?'فعال':'غیرفعال'}</div></div><div className="flex gap-2"><button type="button" disabled={!!busy} onClick={()=>void runConnectionAction(connection,'test')} className="rounded-lg border app-border px-3 py-2 text-xs font-bold">تست ربات</button><button type="button" disabled={!!busy} onClick={()=>void runConnectionAction(connection,'register-webhook')} className="rounded-lg border app-border px-3 py-2 text-xs font-bold">ثبت Webhook</button></div></div>)}</div>
  </div>
  <div className="rounded-2xl border app-border bg-[var(--surface)] p-5">
   <h3 className="font-black">مقصد آرشیو فایل تلگرام</h3><p className="mt-1 text-xs app-muted">شناسه کانال یا گروهی را وارد کنید که ربات در آن دسترسی ارسال فایل دارد. ربات باید مدیر کانال باشد یا اجازه ارسال پیام داشته باشد.</p>
   <label className="mt-3 block text-xs app-muted">اتصال تلگرام<select value={archiveConnection} onChange={e=>setArchiveConnection(e.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="">انتخاب ربات</option>{connections.filter(x=>x.platform==='telegram').map(x=><option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>
   <label className="mt-3 block text-xs app-muted">شناسه کانال / گروه<input value={archiveChatId} onChange={e=>setArchiveChatId(e.target.value)} dir="ltr" placeholder="-1001234567890" className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/></label>
   <label className="mt-3 block text-xs app-muted">نام مقصد<input value={archiveName} onChange={e=>setArchiveName(e.target.value)} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"/></label>
   <label className="mt-3 block text-xs app-muted">نوع مقصد<select value={archiveChatType} onChange={e=>setArchiveChatType(e.target.value as 'channel'|'group')} className="mt-1 w-full rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm"><option value="channel">کانال</option><option value="group">گروه / سوپرگروه</option></select></label>
   <div className="mt-4 space-y-2">{chats.filter(chat=>chat.purpose==='file_archive').map(chat=><div key={chat.id} className="rounded-xl bg-[var(--surface-2)] p-3 text-xs"><b>{chat.display_name||'مقصد آرشیو'}</b><div className="mt-1 app-muted" dir="ltr">{chat.external_chat_id}</div><div className="mt-1 app-muted">{chat.enabled?'فعال':'غیرفعال'} · {chat.chat_type}</div></div>)}</div>
   <button type="button" disabled={!!busy||!archiveConnection||!archiveChatId.trim()} onClick={()=>void addArchiveChat()} className="mt-3 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-sm font-bold text-white">ثبت مقصد آرشیو</button>
  </div>
 </section>
};
