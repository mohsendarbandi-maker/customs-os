import React,{useCallback,useEffect,useState} from 'react';
import {useNavigate} from 'react-router-dom';
type Connection={id:string;platform:'telegram'|'bale';display_name:string;external_account_id:string;bot_username:string|null;enabled:boolean};
type Chat={id:string;connection_id:string;external_chat_id:string;display_name:string|null;enabled:boolean};
type Log={id:string;connection_id:string;direction:string;external_chat_id:string;text_body:string|null;status:string;created_at:string};
const names={telegram:'تلگرام',bale:'بله'};
const field='w-full rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2.5 text-sm outline-none focus:border-[var(--primary)]';
export const MessengerIntegrationsPage:React.FC=()=>{
 const nav=useNavigate();
 const [connections,setConnections]=useState<Connection[]>([]),[chats,setChats]=useState<Chat[]>([]),[messages,setMessages]=useState<Log[]>([]);
 const [platform,setPlatform]=useState<'telegram'|'bale'>('telegram'),[displayName,setDisplayName]=useState(''),[accessToken,setAccessToken]=useState(''),[webhookSecret,setWebhookSecret]=useState('');
 const [connectionId,setConnectionId]=useState(''),[chatId,setChatId]=useState(''),[chatName,setChatName]=useState(''),[selectedChat,setSelectedChat]=useState(''),[draft,setDraft]=useState('');
 const [webhookUrl,setWebhookUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const api=useCallback(async(path:string,init:RequestInit={})=>{
  const headers=new Headers(init.headers);headers.set('accept','application/json');if(init.body!==undefined&&!headers.has('content-type'))headers.set('content-type','application/json');
  const response=await fetch(path,{...init,headers,credentials:'include',cache:'no-store'});
  const data=await response.json().catch(()=>null);
  if(!response.ok||data?.ok===false)throw new Error(data?.error||'درخواست ناموفق بود');
  return data;
 },[]);
 const refresh=useCallback(async()=>{
  setBusy(true);setError('');
  try{const [a,b,m]=await Promise.all([api('/api/messenger/connections'),api('/api/messenger/chats'),api('/api/messenger/messages')]);
   setConnections(a.connections||[]);setChats(b.chats||[]);setMessages(m.messages||[]);
   if(!connectionId&&a.connections?.[0])setConnectionId(a.connections[0].id);
  }catch(e){setError(e instanceof Error?e.message:'دریافت اطلاعات ناموفق بود');}finally{setBusy(false);}
 },[api,connectionId]);
 useEffect(()=>{void refresh();},[refresh]);
 const create=async(e:React.FormEvent)=>{
  e.preventDefault();setBusy(true);setError('');setNotice('');
  try{const d=await api('/api/messenger/connections',{method:'POST',body:JSON.stringify({platform,displayName,accessToken,webhookSecret})});
   setWebhookUrl(d.webhookUrl||'');setNotice('اتصال با موفقیت اعتبارسنجی و وب‌هوک ثبت شد.');setAccessToken('');setWebhookSecret('');setDisplayName('');
   if(d.connection?.id)setConnectionId(d.connection.id);await refresh();
  }catch(e){setError(e instanceof Error?e.message:'ثبت اتصال ناموفق بود');}finally{setBusy(false);}
 };
 const saveChat=async(e:React.FormEvent)=>{
  e.preventDefault();setBusy(true);setError('');
  try{await api('/api/messenger/chats',{method:'POST',body:JSON.stringify({connectionId,externalChatId:chatId,displayName:chatName})});
   setNotice('مقصد پیام ثبت شد. برای دریافت پیام، ربات را به گفتگو اضافه کنید و یک پیام به آن بفرستید.');setChatId('');setChatName('');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'ثبت مقصد ناموفق بود');}finally{setBusy(false);}
 };
 const activeChat=chats.find(x=>x.id===selectedChat);
 const send=async(e:React.FormEvent)=>{
  e.preventDefault();if(!activeChat)return;setBusy(true);setError('');
  try{await api('/api/messenger/messages',{method:'POST',body:JSON.stringify({connectionId:activeChat.connection_id,chatId:activeChat.external_chat_id,text:draft})});
   setDraft('');setNotice('پیام متنی ارسال شد.');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'ارسال پیام ناموفق بود');}finally{setBusy(false);}
 };
 const test=async(id:string)=>{
  setBusy(true);setError('');try{const d=await api('/api/messenger/connections/'+id+'/test',{method:'POST'});setNotice('اتصال سالم است: '+(d.account?.username?'@'+d.account.username:d.account?.id||'تأیید شد'));}catch(e){setError(e instanceof Error?e.message:'آزمایش اتصال ناموفق بود');}finally{setBusy(false);}
 };
 return <main dir="rtl" className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
  <header className="flex items-center justify-between gap-3"><div><h1 className="text-xl font-black">اتصال چت تلگرام و بله</h1><p className="mt-1 text-xs app-muted">مدیریت ربات‌ها، مقصدهای مجاز و پیام‌های متنی · Cloudflare D1</p></div><button type="button" onClick={()=>nav('/settings')} className="rounded-xl border app-border px-3 py-2 text-sm">بازگشت به تنظیمات</button></header>
  {notice&&<div role="status" className="rounded-xl border border-emerald-500/30 p-3 text-sm break-all">{notice}{webhookUrl&&<div className="mt-2"><b>Webhook URL</b><div className="mt-1 font-mono text-xs">{webhookUrl}</div><button className="mt-1 underline" onClick={()=>void navigator.clipboard.writeText(webhookUrl)}>کپی آدرس وب‌هوک</button></div>}</div>}
  {error&&<div role="alert" className="rounded-xl border border-red-500/30 p-3 text-sm text-red-500">{error}</div>}
  <section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><h2 className="font-bold">افزودن ربات</h2><form onSubmit={create} className="mt-3 grid gap-3 md:grid-cols-2">
   <label className="block text-xs font-bold">پیام‌رسان<select className={field+' mt-1'} value={platform} onChange={e=>setPlatform(e.target.value as 'telegram'|'bale')}><option value="telegram">تلگرام</option><option value="bale">بله</option></select></label>
   <label className="block text-xs font-bold">نام اتصال<input className={field+' mt-1'} value={displayName} onChange={e=>setDisplayName(e.target.value)} minLength={2} required placeholder="مثلاً ربات پشتیبانی"/></label>
   <label className="block text-xs font-bold md:col-span-2">توکن ربات<input className={field+' mt-1'} type="password" autoComplete="off" value={accessToken} onChange={e=>setAccessToken(e.target.value)} required placeholder="توکن فقط برای ثبت اتصال ارسال می‌شود"/></label>
   {platform==='telegram'&&<label className="block text-xs font-bold md:col-span-2">Secret وب‌هوک تلگرام (اختیاری)<input className={field+' mt-1'} value={webhookSecret} onChange={e=>setWebhookSecret(e.target.value)} autoComplete="off" placeholder="خالی بگذارید تا خودکار ساخته شود"/></label>}
   <div className="md:col-span-2 flex flex-wrap items-center gap-3"><button disabled={busy} className="rounded-xl bg-[var(--primary)] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">اعتبارسنجی و اتصال ربات</button><span className="text-xs app-muted">توکن به‌صورت رمزنگاری‌شده در D1 ذخیره می‌شود؛ مقدار خام در گزارش‌ها نمایش داده نمی‌شود.</span></div>
  </form></section>
  <section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><div className="flex items-center justify-between"><h2 className="font-bold">ربات‌های متصل</h2><button onClick={()=>void refresh()} disabled={busy} className="rounded-lg border app-border px-3 py-1.5 text-xs">تازه‌سازی</button></div>
   <div className="mt-3 grid gap-2 md:grid-cols-2">{connections.map(c=><article key={c.id} className="rounded-xl border app-border p-3"><div className="flex items-center justify-between"><b>{names[c.platform]} · {c.display_name}</b><span className="text-xs text-emerald-500">فعال</span></div><p className="mt-1 text-xs app-muted">{c.bot_username?'@'+c.bot_username:c.external_account_id}</p><button type="button" disabled={busy} onClick={()=>void test(c.id)} className="mt-3 rounded-lg border app-border px-3 py-1.5 text-xs">آزمایش اتصال</button></article>)}{connections.length===0&&<p className="text-sm app-muted">هنوز رباتی متصل نشده است.</p>}</div>
  </section>
  <div className="grid gap-4 md:grid-cols-2">
   <section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><h2 className="font-bold">ثبت مقصد گفتگو</h2><form onSubmit={saveChat} className="mt-3 space-y-3">
    <label className="block text-xs font-bold">ربات<select className={field+' mt-1'} value={connectionId} onChange={e=>setConnectionId(e.target.value)} required><option value="">انتخاب ربات</option>{connections.map(c=><option key={c.id} value={c.id}>{names[c.platform]} · {c.display_name}</option>)}</select></label>
    <label className="block text-xs font-bold">Chat ID<input className={field+' mt-1'} value={chatId} onChange={e=>setChatId(e.target.value)} required placeholder="شناسه عددی گفتگو"/></label>
    <label className="block text-xs font-bold">نام نمایشی<input className={field+' mt-1'} value={chatName} onChange={e=>setChatName(e.target.value)} placeholder="مثلاً گروه عملیات"/></label>
    <button disabled={busy||!connectionId} className="w-full rounded-xl border app-border px-4 py-3 text-sm font-bold">ذخیره مقصد</button>
   </form><div className="mt-4 space-y-2">{chats.map(c=><button type="button" key={c.id} onClick={()=>setSelectedChat(c.id)} className={'w-full rounded-lg border p-2 text-right text-xs '+(selectedChat===c.id?'border-blue-400 bg-blue-500/5':'app-border')}><b>{c.display_name||c.external_chat_id}</b><div className="mt-1 break-all app-muted">{names[connections.find(x=>x.id===c.connection_id)?.platform||'telegram']} · {c.external_chat_id}</div></button>)}{chats.length===0&&<p className="text-xs app-muted">مقصدی ثبت نشده است.</p>}</div></section>
   <section className="rounded-2xl border app-border bg-[var(--surface)] p-4"><h2 className="font-bold">ارسال پیام متنی</h2><form onSubmit={send} className="mt-3 space-y-3"><label className="block text-xs font-bold">مقصد<select className={field+' mt-1'} value={selectedChat} onChange={e=>setSelectedChat(e.target.value)} required><option value="">انتخاب گفتگو</option>{chats.map(c=><option key={c.id} value={c.id}>{c.display_name||c.external_chat_id}</option>)}</select></label><textarea className={field+' min-h-28'} value={draft} onChange={e=>setDraft(e.target.value)} maxLength={4000} required placeholder="متن پیام"/><button disabled={busy||!activeChat} className="w-full rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-bold text-white">ارسال پیام</button></form>
    <div className="mt-4 space-y-2"><h3 className="text-sm font-bold">آخرین پیام‌ها</h3>{messages.slice(0,12).map(m=><article key={m.id} className="rounded-lg border app-border p-2"><div className="flex justify-between text-[11px] app-muted"><span>{m.direction==='inbound'?'دریافتی':'ارسالی'} · {m.external_chat_id}</span><span>{m.status}</span></div><p className="mt-1 whitespace-pre-wrap break-words text-sm">{m.text_body||'پیام متنی'}</p></article>)}{messages.length===0&&<p className="text-xs app-muted">هنوز پیامی ثبت نشده است.</p>}</div>
   </section>
  </div>
  <p className="rounded-xl border border-amber-500/30 p-3 text-xs app-muted">مرحله فعلی فقط پیام متنی تلگرام و بله است. برای دریافت پیام، ربات را به گروه یا گفتگوی موردنظر اضافه کنید و یک پیام برای ربات بفرستید. فایل، واتساپ و روبیکا در این مرحله فعال نیستند.</p>
 </main>;
};
export default MessengerIntegrationsPage;
