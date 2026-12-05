interface MessengerStatement {
  bind(...values: unknown[]): MessengerStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface MessengerDB { prepare(sql: string): MessengerStatement; }
interface MessengerProfile { id: string; organization_id: string; role: string; is_active: boolean; }
interface MessengerEnv { MESSENGER_CREDENTIALS_ENCRYPTION_KEY?: string; }
// Phase 1 intentionally supports text-only Telegram and Bale transport.
// Binary uploads, daily reports and other providers remain out of this migration scope.
type Platform = 'telegram' | 'bale';
type Connection = { id:string; organization_id:string; platform:Platform; display_name:string; encrypted_access_token:string; encrypted_webhook_secret:string; external_account_id:string|null; bot_username:string|null; enabled:number; };
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff'}});
const fail=(error:string,status:number)=>json({ok:false,error},status);
const manager=(p:MessengerProfile)=>['owner','admin'].includes(p.role);
const uuid=()=>crypto.randomUUID();
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function cryptoKey(env:MessengerEnv){
 const master=env.MESSENGER_CREDENTIALS_ENCRYPTION_KEY||'';
 if(master.length<32)throw new Error('MESSENGER_ENCRYPTION_NOT_CONFIGURED');
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(master),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey(
  {name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('customs-os-messenger-credentials-v1'),info:new TextEncoder().encode('messenger-credentials-aes-gcm-v1')},
  material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
 );
}
async function seal(env:MessengerEnv,value:string){
 const key=await cryptoKey(env),iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(value));
 return b64(iv)+'.'+b64(new Uint8Array(encrypted));
}
async function unseal(env:MessengerEnv,value:string){
 const [iv,cipher]=value.split('.');
 if(!iv||!cipher)throw new Error('CREDENTIAL_DECRYPT_FAILED');
 const key=await cryptoKey(env);
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},key,unb64(cipher));
 return new TextDecoder().decode(plain);
}
function platformBase(platform:Platform,token:string){return platform==='telegram'?'https://api.telegram.org/bot'+token+'/':'https://tapi.bale.ai/bot'+token+'/';}
async function provider(token:string,platform:Platform,method:string,body?:unknown){
 const response=await fetch(platformBase(platform,token)+method,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});
 const data=await response.json().catch(()=>null) as any;
 if(!response.ok||data?.ok===false||data?.error)throw new Error(platform.toUpperCase()+'_API_'+response.status);
 return data;
}
const isPlatform=(v:unknown):v is Platform=>v==='telegram'||v==='bale';
async function owned(db:MessengerDB,id:string,p:MessengerProfile,env:MessengerEnv,enabled=true){
 const c=await db.prepare('SELECT * FROM messenger_connections WHERE id=? AND organization_id=?').bind(id,p.organization_id).first<Connection>();
 if(!c|| (enabled&&!c.enabled))throw new Error('CONNECTION_NOT_FOUND');
 const token=await unseal(env,c.encrypted_access_token);
 return {c,token};
}
export async function handleMessengerApi(request:Request,db:MessengerDB,url:URL,p:MessengerProfile,env:MessengerEnv):Promise<Response|null>{
 if(!url.pathname.startsWith('/api/messenger/'))return null;
 if(!manager(p))return fail('FORBIDDEN',403);
 if((request.headers.get('origin')&&request.headers.get('origin')!==url.origin)||request.headers.get('sec-fetch-site')==='cross-site')return fail('ORIGIN_FORBIDDEN',403);
 const path=url.pathname;
 try{
  if(path==='/api/messenger/connections'&&request.method==='GET'){
   const rows=await db.prepare('SELECT id,platform,display_name,external_account_id,bot_username,enabled,created_at,updated_at FROM messenger_connections WHERE organization_id=? ORDER BY created_at DESC').bind(p.organization_id).all();
   return json({ok:true,connections:rows.results});
  }
  if(path==='/api/messenger/connections'&&request.method==='POST'){
   if((env.MESSENGER_CREDENTIALS_ENCRYPTION_KEY||'').trim().length<32)return fail('MESSENGER_ENCRYPTION_NOT_CONFIGURED',503);
   const b=await request.json() as any;
   if(!isPlatform(b.platform)||typeof b.displayName!=='string'||b.displayName.trim().length<2||typeof b.accessToken!=='string'||b.accessToken.trim().length<10)return fail('INVALID_CONNECTION_INPUT',422);
   const id=uuid(),token=b.accessToken.trim(),secret= b.platform==='telegram' ? (typeof b.webhookSecret==='string'&&b.webhookSecret.trim()?b.webhookSecret.trim():b64(crypto.getRandomValues(new Uint8Array(24)))) : b64(crypto.getRandomValues(new Uint8Array(24)));
   if(b.platform==='telegram'&&!/^[A-Za-z0-9_-]{1,256}$/.test(secret))return fail('INVALID_TELEGRAM_WEBHOOK_SECRET',422);
   const info=await provider(token,b.platform,'getMe');
   const bot=info.result||{};
   if(!bot.id)return fail('BOT_ID_MISSING',502);
   const webhook=b.platform==='telegram'?url.origin+'/webhooks/messenger/telegram/'+id:url.origin+'/webhooks/messenger/bale/'+id+'/'+secret;
   await provider(token,b.platform,'setWebhook',b.platform==='telegram'?{url:webhook,secret_token:secret,allowed_updates:['message','edited_message']}:{url:webhook});
   const encryptedToken=await seal(env,token),encryptedSecret=await seal(env,secret),at=new Date().toISOString();
   await db.prepare('INSERT INTO messenger_connections (id,organization_id,platform,display_name,encrypted_access_token,encrypted_webhook_secret,external_account_id,bot_username,enabled,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?,?)').bind(id,p.organization_id,b.platform,b.displayName.trim().slice(0,100),encryptedToken,encryptedSecret,String(bot.id),bot.username||null,p.id,at,at).run();
   return json({ok:true,connection:{id,platform:b.platform,display_name:b.displayName.trim(),external_account_id:String(bot.id),bot_username:bot.username||null,enabled:true},webhookUrl:webhook},201);
  }
  const test=path.match(/^\/api\/messenger\/connections\/([0-9a-f-]+)\/test$/i);
  if(test&&request.method==='POST'){
   const {c,token}=await owned(db,test[1],p,env,false),info=await provider(token,c.platform,'getMe');
   return json({ok:true,account:{id:String(info.result?.id||''),username:info.result?.username||null,firstName:info.result?.first_name||null}});
  }
  if(path==='/api/messenger/chats'&&request.method==='GET'){
   const rows=await db.prepare('SELECT id,connection_id,external_chat_id,display_name,enabled,created_at FROM messenger_chats WHERE organization_id=? ORDER BY created_at DESC').bind(p.organization_id).all();
   return json({ok:true,chats:rows.results});
  }
  if(path==='/api/messenger/chats'&&request.method==='POST'){
   const b=await request.json() as any;
   if(typeof b.connectionId!=='string'||typeof b.externalChatId!=='string'||!b.externalChatId.trim())return fail('INVALID_CHAT_INPUT',422);
   await owned(db,b.connectionId,p,env,false);
   const id=uuid(),at=new Date().toISOString();
   await db.prepare('INSERT INTO messenger_chats (id,organization_id,connection_id,external_chat_id,display_name,enabled,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?) ON CONFLICT(connection_id,external_chat_id) DO UPDATE SET display_name=excluded.display_name,enabled=1,updated_at=excluded.updated_at').bind(id,p.organization_id,b.connectionId,b.externalChatId.trim().slice(0,200),typeof b.displayName==='string'?b.displayName.slice(0,120):null,at,at).run();
   const saved=await db.prepare('SELECT id,connection_id,external_chat_id,display_name,enabled FROM messenger_chats WHERE connection_id=? AND external_chat_id=?').bind(b.connectionId,b.externalChatId.trim()).first();
   return json({ok:true,chat:saved},201);
  }
  if(path==='/api/messenger/messages'&&request.method==='GET'){
   const rows=await db.prepare('SELECT id,connection_id,direction,message_type,external_message_id,external_chat_id,text_body,status,error_code,created_at FROM message_logs WHERE organization_id=? ORDER BY created_at DESC LIMIT 100').bind(p.organization_id).all();
   return json({ok:true,messages:rows.results});
  }
  if(path==='/api/messenger/messages'&&request.method==='POST'){
   const b=await request.json() as any;
   if(typeof b.connectionId!=='string'||typeof b.chatId!=='string'||typeof b.text!=='string'||!b.text.trim()||b.text.length>4000)return fail('INVALID_MESSAGE',422);
   const {c,token}=await owned(db,b.connectionId,p,env);
   const target=await db.prepare('SELECT id FROM messenger_chats WHERE organization_id=? AND connection_id=? AND external_chat_id=? AND enabled=1').bind(p.organization_id,c.id,b.chatId).first();
   if(!target)return fail('CHAT_NOT_ALLOWED',403);
   try{
    const sent=await provider(token,c.platform,'sendMessage',{chat_id:b.chatId,text:b.text.trim(),disable_web_page_preview:true});
    const at=new Date().toISOString();
    await db.prepare('INSERT INTO message_logs (id,organization_id,connection_id,external_chat_id,direction,message_type,text_body,external_message_id,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(),p.organization_id,c.id,b.chatId,'outbound','text',b.text.trim(),String(sent.result?.message_id||''),'sent',at).run();
    return json({ok:true,status:'sent',externalMessageId:String(sent.result?.message_id||'')});
   }catch(e){
    await db.prepare('INSERT INTO message_logs (id,organization_id,connection_id,external_chat_id,direction,message_type,text_body,status,error_code,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(),p.organization_id,c.id,b.chatId,'outbound','text',b.text.trim(),'failed',e instanceof Error?e.message:'SEND_FAILED',new Date().toISOString()).run();
    return fail(e instanceof Error?e.message:'SEND_FAILED',502);
   }
  }
  return fail('METHOD_OR_ROUTE_NOT_ALLOWED',405);
 }catch(e){const code=e instanceof Error?e.message:'MESSENGER_OPERATION_FAILED';return fail(code,code==='CONNECTION_NOT_FOUND'?404:code==='MESSENGER_ENCRYPTION_NOT_CONFIGURED'?503:502);}
}
export async function handleMessengerWebhook(request:Request,db:MessengerDB,url:URL,env:MessengerEnv):Promise<Response|null>{
 const match=url.pathname.match(/^\/webhooks\/messenger\/(telegram|bale)\/([0-9a-f-]+)(?:\/([A-Za-z0-9_-]+))?$/i);
 if(!match||request.method!=='POST')return null;
 const platform=match[1] as Platform,id=match[2],pathSecret=match[3]||null;
 try{
  const c=await db.prepare('SELECT * FROM messenger_connections WHERE id=? AND platform=? AND enabled=1').bind(id,platform).first<Connection>();
  if(!c)return fail('CONNECTION_NOT_FOUND',404);
  const secret=await unseal(env,c.encrypted_webhook_secret);
  if(platform==='telegram'&&request.headers.get('x-telegram-bot-api-secret-token')!==secret)return fail('WEBHOOK_FORBIDDEN',403);
  if(platform==='bale'&&pathSecret!==secret)return fail('WEBHOOK_FORBIDDEN',403);
  const update=await request.json() as any;
  const updateId=String(update.update_id??update.message?.message_id??'');
  if(!updateId)return json({ok:true,ignored:true});
  const inserted=await db.prepare('INSERT OR IGNORE INTO webhook_events (id,connection_id,platform,external_update_id,received_at) VALUES (?,?,?,?,?)').bind(uuid(),id,platform,updateId,new Date().toISOString()).run();
  if(!(inserted.meta?.changes||0))return json({ok:true,replayed:true});
  const msg=update.message||update.edited_message;
  const text=typeof msg?.text==='string'?msg.text:null;
  const chatId=msg?.chat?.id===undefined?null:String(msg.chat.id);
  if(chatId&&text){
   const at=new Date().toISOString();
   await db.prepare('INSERT INTO messenger_chats (id,organization_id,connection_id,external_chat_id,display_name,enabled,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?) ON CONFLICT(connection_id,external_chat_id) DO UPDATE SET display_name=COALESCE(excluded.display_name,messenger_chats.display_name),updated_at=excluded.updated_at').bind(uuid(),c.organization_id,c.id,chatId,msg.chat.title||msg.from?.first_name||null,at,at).run();
   await db.prepare('INSERT INTO message_logs (id,organization_id,connection_id,external_chat_id,direction,message_type,text_body,external_message_id,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(uuid(),c.organization_id,c.id,chatId,'inbound','text',text,String(msg.message_id||''),'received',at).run();
  }
  return json({ok:true,accepted:true});
 }catch{return fail('WEBHOOK_PROCESSING_FAILED',500);}
}
