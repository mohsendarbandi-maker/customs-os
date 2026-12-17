import React,{useCallback,useEffect,useMemo,useRef,useState}from'react';
import{MessageSquare,RefreshCw,Send,X}from'lucide-react';
import{supabase}from'../../lib/supabase';

type Connection={id:string;platform:string;display_name:string;enabled:boolean};
type MessengerChat={id:string;connection_id:string;external_chat_id:string;chat_type:string;purpose:string;display_name:string|null;enabled:boolean;conversation_id:string|null};
type MessageLog={id:string;connection_id:string;direction:string;message_type:string;external_message_id:string|null;external_chat_id:string;status:string;payload_summary:Record<string,unknown>|null;created_at:string};

const platformName=(value:string)=>value==='bale'?'بله':value==='telegram'?'تلگرام':value;
const stamp=(value:string)=>new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(value));

export const MessengerInboxPanel:React.FC<{onClose:()=>void;embedded?:boolean}>=({onClose,embedded=false})=>{
 const[connections,setConnections]=useState<Connection[]>([]);
 const[chats,setChats]=useState<MessengerChat[]>([]);
 const[selectedId,setSelectedId]=useState('');
 const[messages,setMessages]=useState<MessageLog[]>([]);
 const[draft,setDraft]=useState('');
 const[busy,setBusy]=useState(false);
 const[loading,setLoading]=useState(true);
 const[error,setError]=useState('');
 const[notice,setNotice]=useState('');
 const selectedIdRef=useRef(selectedId);
 useEffect(()=>{selectedIdRef.current=selectedId;},[selectedId]);

 const api=useCallback(async <T = any,>(path:string,init:RequestInit={}):Promise<T>=>{
  let jwt:string|null=null;
  try{const {data}=await supabase.auth.getSession();jwt=data.session?.access_token||null;}catch{/* D1-only sessions use the signed same-origin Worker bridge. */}
  const headers=new Headers(init.headers);
  if(jwt)headers.set('Authorization','Bearer '+jwt);
  headers.set('apikey',(import.meta as any).env.VITE_SUPABASE_ANON_KEY||'');
  if(typeof init.body==='string'&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
  let response=await fetch(path,{...init,headers,cache:'no-store'});
  if(response.status===401&&jwt){headers.delete('Authorization');response=await fetch(path,{...init,headers,cache:'no-store'});}
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload?.ok===false)throw new Error(String(payload?.error||'درخواست پیام‌رسان ناموفق بود.'));
  return payload as T;
 },[]);

 const visibleChats=useMemo(()=>chats.filter(chat=>chat.purpose==='inbox'&&connections.some(c=>c.id===chat.connection_id&&['telegram','bale'].includes(c.platform))),[chats,connections]);
 const selected=visibleChats.find(chat=>chat.id===selectedId)||null;
 const selectedConnection=selected?connections.find(c=>c.id===selected.connection_id):null;

 const loadMessages=useCallback(async(chat:MessengerChat)=>{
  const params=new URLSearchParams({connectionId:chat.connection_id,chatId:chat.external_chat_id,limit:'100'});
  const result=await api<{messages:MessageLog[]}>('/api/messenger/messages?'+params.toString());
  setMessages(result.messages||[]);
 },[api]);

 const refresh=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const[a,b]=await Promise.all([
    api<{connections:Connection[]}>('/api/messenger/connections'),
    api<{chats:MessengerChat[]}>('/api/messenger/chats'),
   ]);
   setConnections(a.connections||[]);
   const allowed=(b.chats||[]).filter(chat=>chat.purpose==='inbox'&&(a.connections||[]).some(c=>c.id===chat.connection_id&&['telegram','bale'].includes(c.platform)));
   setChats(allowed);
   const next=allowed.find(chat=>chat.id===selectedIdRef.current)||allowed[0]||null;
   setSelectedId(next?.id||'');
   if(next)await loadMessages(next);else setMessages([]);
  }catch(e){setError(e instanceof Error?e.message:'دریافت گفتگوهای پیام‌رسان ناموفق بود.');}
  finally{setLoading(false);}
 },[api,loadMessages]);

 useEffect(()=>{void refresh();},[refresh]);
 useEffect(()=>{
  if(!selected)return;
  let active=true;
  const poll=async()=>{try{const params=new URLSearchParams({connectionId:selected.connection_id,chatId:selected.external_chat_id,limit:'100'});const d=await api<{messages:MessageLog[]}>('/api/messenger/messages?'+params.toString());if(active)setMessages(d.messages||[]);}catch{/* Keep the last successfully loaded messages visible. */}};
  const timer=window.setInterval(()=>{void poll();},10000);
  return()=>{active=false;window.clearInterval(timer);};
 },[api,selected?.id,selected?.connection_id,selected?.external_chat_id]);

 const choose=async(chat:MessengerChat)=>{setSelectedId(chat.id);setMessages([]);setError('');try{await loadMessages(chat);}catch(e){setError(e instanceof Error?e.message:'دریافت پیام‌ها ناموفق بود.');}};
 const enable=async(chat:MessengerChat)=>{
  setBusy(true);setError('');setNotice('');
  try{
   await api('/api/messenger/chats',{method:'POST',body:JSON.stringify({connectionId:chat.connection_id,externalChatId:chat.external_chat_id,chatType:chat.chat_type||'private',displayName:chat.display_name||platformName(connections.find(c=>c.id===chat.connection_id)?.platform||'پیام‌رسان'),purpose:'inbox',conversationId:null,enabled:true})});
   setNotice('گفتگو فعال شد؛ پیام‌های جدید از این پس در همین صندوق نمایش داده می‌شوند.');
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'فعال‌سازی گفتگو ناموفق بود.');}
  finally{setBusy(false);}
 };
 const send=async(e:React.FormEvent)=>{
  e.preventDefault();if(!selected||!selected.enabled||!draft.trim())return;
  setBusy(true);setError('');setNotice('');
  try{
   await api('/api/messenger/messages',{method:'POST',body:JSON.stringify({connectionId:selected.connection_id,chatId:selected.external_chat_id,text:draft.trim()})});
   setDraft('');await loadMessages(selected);setNotice('پیام ارسال شد.');
  }catch(err){setError(err instanceof Error?err.message:'ارسال پیام ناموفق بود.');}
  finally{setBusy(false);}
 };

 return <div className={embedded?'flex-1 min-h-0 min-w-0 flex flex-col':'fixed inset-0 z-[860] bg-black/55 flex items-end md:items-center justify-center'} onClick={embedded?undefined:onClose}>
  <section dir="rtl" className={embedded?'w-full h-full min-h-0 border-0 bg-[var(--surface)] overflow-hidden flex flex-col':'w-full h-[94dvh] md:h-[min(760px,88vh)] md:max-w-5xl rounded-t-3xl md:rounded-2xl border app-border bg-[var(--surface)] shadow-2xl overflow-hidden flex flex-col'} onClick={e=>e.stopPropagation()}>
   <header className="shrink-0 flex items-center justify-between gap-3 p-4 border-b app-border">
    <div className="flex items-center gap-3 min-w-0"><span className="h-10 w-10 rounded-xl bg-[var(--surface-2)] grid place-items-center"><MessageSquare size={19}/></span><div className="min-w-0"><b>صندوق بله و تلگرام</b><p className="text-xs app-muted mt-1">فقط گفتگوهایی که به ربات پیام داده‌اند · پاسخ متنی از سایت</p></div></div>
    <div className="flex items-center gap-2"><button type="button" onClick={()=>void refresh()} disabled={busy||loading} className="h-10 w-10 rounded-xl border app-border grid place-items-center disabled:opacity-40" title="تازه‌سازی"><RefreshCw size={17}/></button><button type="button" onClick={onClose} className="h-10 w-10 rounded-xl border app-border grid place-items-center" aria-label="بستن"><X size={18}/></button></div>
   </header>
   {error&&<div role="alert" className="mx-3 mt-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-500">{error}</div>}
   {notice&&<div role="status" className="mx-3 mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-600">{notice}</div>}
   <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)]">
    <aside className={(selected?'hidden md:flex':'flex')+' min-h-0 flex-col border-l app-border'}>
     <div className="p-3 border-b app-border flex items-center justify-between"><b className="text-sm">مخاطبان ربات</b><span className="text-xs app-muted">{visibleChats.length}</span></div>
     <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
      {loading&&<p className="p-3 text-xs app-muted">در حال دریافت گفتگوها…</p>}
      {!loading&&!visibleChats.length&&<div className="p-3 text-xs leading-6 app-muted">هنوز گفتگوی خصوصی شناسایی نشده است. در تلگرام یا بله به ربات پیام بدهید یا دستور /start را بفرستید؛ سپس این فهرست را تازه‌سازی کنید.</div>}
      {visibleChats.map(chat=>{const conn=connections.find(c=>c.id===chat.connection_id);return <button key={chat.id} type="button" onClick={()=>void choose(chat)} className={'w-full text-right rounded-xl border p-3 '+(selectedId===chat.id?'border-[var(--primary)] bg-[var(--surface-2)]':'app-border hover:bg-[var(--surface-2)]')}>
       <div className="flex items-center justify-between gap-2"><b className="truncate text-sm">{chat.display_name||chat.external_chat_id}</b><span className="shrink-0 text-[10px] app-muted">{platformName(conn?.platform||'')}</span></div>
       <div className="mt-1 truncate text-[10px] app-muted" dir="ltr">{chat.external_chat_id}</div>
       <div className="mt-2 flex items-center justify-between"><span className={'text-[10px] '+(chat.enabled?'text-emerald-600':'text-amber-600')}>{chat.enabled?'فعال':'نیازمند فعال‌سازی'}</span><span className="text-[10px] app-muted">{chat.chat_type==='private'?'خصوصی':'گفتگو'}</span></div>
      </button>})}
     </div>
    </aside>
    <div className={(selected?'flex':'hidden md:flex')+' min-h-0 flex-col'}>
     {!selected&&<div className="flex-1 grid place-items-center p-6 text-center text-sm app-muted">برای مشاهده پیام‌ها، یک مخاطب را انتخاب کنید.</div>}
     {selected&&<>
      <div className="shrink-0 flex items-center gap-3 p-3 border-b app-border">
       <button type="button" onClick={()=>setSelectedId('')} className="md:hidden h-9 w-9 rounded-lg border app-border grid place-items-center" aria-label="بازگشت به مخاطبان">›</button>
       <div className="min-w-0 flex-1"><b className="block truncate text-sm">{selected.display_name||selected.external_chat_id}</b><span className="text-[10px] app-muted">{platformName(selectedConnection?.platform||'')} · <span dir="ltr">{selected.external_chat_id}</span></span></div>
       {!selected.enabled&&<button type="button" onClick={()=>void enable(selected)} disabled={busy} className="shrink-0 rounded-xl bg-[var(--primary)] text-white px-3 py-2 text-xs font-bold disabled:opacity-40">فعال‌سازی گفتگو</button>}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
       {!messages.length&&<p className="py-8 text-center text-xs app-muted">{selected.enabled?'هنوز پیامی در این گفتگو ثبت نشده است.':'برای دریافت پیام‌های بعدی، ابتدا گفتگو را فعال کنید.'}</p>}
       {messages.map(message=>{const payload=message.payload_summary||{};const body=String(payload.text||'').trim();const sender=String(payload.senderName||'').trim();return <div key={message.id} className={'max-w-[88%] rounded-2xl border p-3 '+(message.direction==='outbound'?'mr-auto bg-[var(--surface-2)] app-border':'ml-auto border-[var(--primary)]/20 bg-[var(--primary)]/5')}>
        <div className="flex items-center justify-between gap-4 text-[10px] app-muted"><span>{message.direction==='inbound'?(sender||'مخاطب'):'ارسال از سایت'}</span><span>{stamp(message.created_at)}</span></div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm">{body|| (message.message_type==='document'?'📎 فایل/سند دریافتی': 'پیام غیرمتنی')}</p>
        {message.status==='failed'&&<span className="mt-2 block text-[10px] text-red-500">ارسال ناموفق</span>}
       </div>})}
      </div>
      <form onSubmit={send} className="shrink-0 border-t app-border p-3 flex items-end gap-2">
       <textarea value={draft} onChange={e=>setDraft(e.target.value)} rows={2} maxLength={4000} disabled={!selected.enabled||busy} placeholder={selected.enabled?'پیام خود را بنویسید…':'برای ارسال، گفتگو را فعال کنید.'} className="min-h-11 max-h-28 flex-1 resize-y rounded-xl border app-border bg-[var(--surface-2)] p-3 text-sm outline-none disabled:opacity-50"/>
       <button type="submit" disabled={!selected.enabled||busy||!draft.trim()} className="h-11 w-11 shrink-0 rounded-xl bg-[var(--primary)] text-white grid place-items-center disabled:opacity-40" aria-label="ارسال پیام"><Send size={17}/></button>
      </form>
     </>}
    </div>
   </div>
  </section>
 </div>;
};
