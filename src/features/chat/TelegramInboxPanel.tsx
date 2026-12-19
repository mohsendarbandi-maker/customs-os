import React,{useCallback,useEffect,useMemo,useState}from'react';
import{MessageCircle,RefreshCw,Send,X}from'lucide-react';

type Connection={id:string;platform:string;display_name:string;enabled:number};
type Chat={id:string;connection_id:string;external_chat_id:string;display_name:string|null;purpose:string;enabled:number;chat_type:string};
type Message={id:string;connection_id:string;external_chat_id:string;direction:string;sender_name:string|null;text_body:string|null;file_name:string|null;status:string;created_at:string};

export function TelegramInboxPanel({open,onClose}:{open:boolean;onClose:()=>void}){
 const[connections,setConnections]=useState<Connection[]>([]);
 const[chats,setChats]=useState<Chat[]>([]);
 const[messages,setMessages]=useState<Message[]>([]);
 const[selected,setSelected]=useState('');
 const[draft,setDraft]=useState('');
 const[busy,setBusy]=useState(false);
 const[error,setError]=useState('');
 const load=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const [c,m,h]=await Promise.all([
    fetch('/api/messenger/connections',{credentials:'same-origin',cache:'no-store'}),
    fetch('/api/messenger/chats',{credentials:'same-origin',cache:'no-store'}),
    fetch('/api/messenger/messages',{credentials:'same-origin',cache:'no-store'})
   ]);
   const [cp,mp,hp]=await Promise.all([c.json(),m.json(),h.json()]);
   if(!c.ok||!cp.ok)throw new Error(cp.error||'دریافت اتصال تلگرام ناموفق بود.');
   if(!m.ok||!mp.ok)throw new Error(mp.error||'دریافت گفتگوهای تلگرام ناموفق بود.');
   if(!h.ok||!hp.ok)throw new Error(hp.error||'دریافت پیام‌های تلگرام ناموفق بود.');
   const telegramConnections=(cp.connections||[]).filter((x:Connection)=>x.platform==='telegram');
   const connectionIds=new Set(telegramConnections.map((x:Connection)=>x.id));
   const telegramChats=(mp.chats||[]).filter((x:Chat)=>connectionIds.has(x.connection_id));
   setConnections(telegramConnections);setChats(telegramChats);
   setMessages((hp.messages||[]).filter((x:Message)=>connectionIds.has(x.connection_id)));
   setSelected(current=>current&&telegramChats.some((x:Chat)=>x.id===current)?current:(telegramChats[0]?.id||''));
  }catch(e){setError(e instanceof Error?e.message:'ارتباط با درگاه تلگرام ناموفق بود.')}
  finally{setBusy(false)}
 },[]);
 useEffect(()=>{if(open)void load()},[open,load]);
 const current=chats.find(x=>x.id===selected)||null;
 const currentMessages=useMemo(()=>current?messages.filter(x=>x.connection_id===current.connection_id&&x.external_chat_id===current.external_chat_id).sort((a,b)=>a.created_at.localeCompare(b.created_at)) :[],[current,messages]);
 const send=async()=>{
  if(!current||!draft.trim()||busy)return;
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/messenger/messages',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({connectionId:current.connection_id,chatId:current.external_chat_id,text:draft.trim()})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok||!body.ok)throw new Error(body.error||'ارسال پیام تلگرام ناموفق بود.');
   setDraft('');await load();
  }catch(e){setError(e instanceof Error?e.message:'ارسال پیام ناموفق بود.')}
  finally{setBusy(false)}
 };
 if(!open)return null;
 return <div className="fixed inset-0 z-[120] bg-black/60 p-2 md:p-6" dir="rtl">
  <section className="mx-auto flex h-full max-w-5xl flex-col overflow-hidden rounded-2xl border app-border bg-[var(--surface)] shadow-2xl">
   <header className="flex shrink-0 items-center gap-3 border-b app-border p-3">
    <div className="grid h-10 w-10 place-items-center rounded-full bg-sky-500/15 text-sky-500"><MessageCircle size={20}/></div>
    <div className="min-w-0 flex-1"><b>پیام‌های تلگرام</b><p className="text-xs app-muted">پیام‌های دریافت‌شده و ارسال از طریق ربات متصل</p></div>
    <button type="button" onClick={()=>void load()} disabled={busy} className="rounded-lg border app-border p-2" title="بروزرسانی"><RefreshCw size={17}/></button>
    <button type="button" onClick={onClose} className="rounded-lg border app-border p-2" title="بستن"><X size={17}/></button>
   </header>
   {error&&<div role="alert" className="mx-3 mt-3 rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm">{error}</div>}
   <div className="flex min-h-0 flex-1">
    <aside className="w-36 shrink-0 overflow-y-auto border-l app-border sm:w-64">
     {chats.length===0&&<p className="p-3 text-xs app-muted">هنوز گفتگوی تلگرامی ثبت نشده است. ابتدا ربات را به یک چت اضافه و آن چت را در تنظیمات ثبت کنید.</p>}
     {chats.map(chat=><button type="button" key={chat.id} onClick={()=>setSelected(chat.id)} className={'block w-full border-b app-border p-3 text-right '+(selected===chat.id?'bg-[var(--primary)]/10':'hover:bg-black/5 dark:hover:bg-white/5')}>
      <b className="block truncate text-xs">{chat.display_name||chat.external_chat_id}</b>
      <span className="mt-1 block truncate text-[10px] app-muted">{chat.purpose==='file_archive'?'آرشیو فایل':chat.purpose==='inbox'?'صندوق ورودی':'گفتگوی متصل'} · {chat.enabled?'فعال':'فقط دریافت'}</span>
     </button>)}
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
     <div className="border-b app-border p-3"><b className="text-sm">{current?.display_name||current?.external_chat_id||'یک گفتگوی تلگرام انتخاب کنید'}</b>{current&&<p className="mt-1 text-[10px] app-muted" dir="ltr">{current.external_chat_id}</p>}</div>
     <div className="flex-1 space-y-2 overflow-y-auto p-3">
      {currentMessages.map(message=><div key={message.id} className={'max-w-[88%] rounded-xl p-3 text-sm '+(message.direction==='outbound'?'mr-auto bg-sky-500/10':'ml-auto bg-[var(--surface-2)]')}>
       {message.sender_name&&<b className="mb-1 block text-[10px] app-muted">{message.sender_name}</b>}
       <p className="whitespace-pre-wrap break-words">{message.text_body||('📎 '+(message.file_name||'پیوست'))}</p>
       <span className="mt-2 block text-[9px] app-muted">{new Date(message.created_at).toLocaleString('fa-IR')}</span>
      </div>)}
      {current&&currentMessages.length===0&&<p className="py-8 text-center text-xs app-muted">پیامی برای این گفتگو ثبت نشده است.</p>}
     </div>
     <form className="flex shrink-0 gap-2 border-t app-border p-3" onSubmit={e=>{e.preventDefault();void send()}}>
      <input value={draft} onChange={e=>setDraft(e.target.value)} disabled={!current||!current.enabled||busy} placeholder={current?.enabled?'پیام تلگرام…':'این گفتگو برای ارسال فعال نیست'} className="min-w-0 flex-1 rounded-xl border app-border bg-[var(--surface-2)] px-3 py-2 text-sm"/>
      <button type="submit" disabled={!current||!current.enabled||!draft.trim()||busy} className="rounded-xl bg-[var(--primary)] px-4 text-white disabled:opacity-40"><Send size={17}/></button>
     </form>
    </div>
   </div>
   <div className="border-t app-border px-3 py-2 text-[10px] app-muted">{connections.length} ربات تلگرام · {chats.length} گفتگو · {messages.length} پیام بارگذاری‌شده</div>
  </section>
 </div>;
}
