export interface ChatD1Statement {
  bind(...values: unknown[]): ChatD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface ChatD1Database {
  prepare(sql: string): ChatD1Statement;
  batch(statements: ChatD1Statement[]): Promise<unknown[]>;
}
export interface ChatProfile { id:string; organization_id:string; role:string; is_active:boolean; }
interface ConversationRow { id:string; organization_id:string; type:'direct'|'group'; title:string|null; created_by:string; created_at:string; updated_at:string; member_role?:string; direct_partner_name?:string|null; }
interface MessageRow { id:string; organization_id:string; conversation_id:string; sender_id:string; client_uuid:string; message_type:'text'; body:string|null; reply_to_message_id:string|null; created_at:string; updated_at:string; edited_at:string|null; deleted_at:string|null; sender_name?:string|null; }
const ROOT='/api/chat', BODY_LIMIT=8000, MEMBER_LIMIT=30;
const ROLES=new Set(['owner','admin','broker','accountant','warehouse','client']);
const CONV_COLS='id,organization_id,type,title,created_by,client_uuid,created_at,updated_at,deleted_at';
const MSG_COLS='id,organization_id,conversation_id,sender_id,client_uuid,message_type,body,reply_to_message_id,created_at,updated_at,edited_at,deleted_at';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
const fail=(error:string,status:number,extra:Record<string,unknown>={})=>json({ok:false,error,...extra},status);
const isObject=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const sameOrigin=(r:Request,u:URL)=>{const o=r.headers.get('origin');return(!o||o===u.origin)&&r.headers.get('sec-fetch-site')!=='cross-site';};
const clean=(v:unknown,max:number)=>typeof v==='string'&&v.trim()&&v.trim().length<=max?v.trim():null;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const readBody=async(r:Request):Promise<Record<string,unknown>|Response>=>{
 if(Number(r.headers.get('content-length')||0)>16*1024)return fail('REQUEST_TOO_LARGE',413);
 let raw:string;try{raw=await r.text();}catch{return fail('INVALID_JSON',400);}
 if(new TextEncoder().encode(raw).byteLength>16*1024)return fail('REQUEST_TOO_LARGE',413);
 try{const v:unknown=JSON.parse(raw);return isObject(v)?v:fail('INVALID_REQUEST',400);}catch{return fail('INVALID_JSON',400);}
};
const limit=(raw:string|null,fallback:number,max:number)=>{const n=Number(raw);return raw&&Number.isSafeInteger(n)&&n>=1&&n<=max?n:fallback;};
const getConversation=(db:ChatD1Database,id:string,p:ChatProfile)=>db.prepare(
 'SELECT c.id,c.organization_id,c.type,c.title,c.created_by,c.created_at,c.updated_at,m.role AS member_role '+
 'FROM chat_conversations c JOIN chat_conversation_members m ON m.conversation_id=c.id AND m.organization_id=c.organization_id '+
 'WHERE c.id=? AND c.organization_id=? AND c.deleted_at IS NULL AND m.user_id=? AND m.left_at IS NULL LIMIT 1',
).bind(id,p.organization_id,p.id).first<ConversationRow>();
const getMessage=(db:ChatD1Database,id:string,p:ChatProfile)=>db.prepare(
 'SELECT m.'+MSG_COLS.split(',').join(',m.')+',p.full_name AS sender_name FROM chat_messages m '+
 'JOIN chat_conversation_members mine ON mine.conversation_id=m.conversation_id AND mine.organization_id=m.organization_id '+
 'AND mine.user_id=? AND mine.left_at IS NULL LEFT JOIN profiles p ON p.id=m.sender_id AND p.organization_id=m.organization_id '+
 'WHERE m.id=? AND m.organization_id=? AND m.deleted_at IS NULL LIMIT 1',
).bind(p.id,id,p.organization_id).first<MessageRow>();
const audit=(db:ChatD1Database,r:Request,p:ChatProfile,action:'create'|'update'|'delete',type:'chat_conversation'|'chat_message',
 id:string,before:unknown,after:unknown,at:string)=>db.prepare(
 'INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
).bind(crypto.randomUUID(),p.organization_id,p.id,action,type,id,before===null?null:JSON.stringify(before),after===null?null:JSON.stringify(after),r.headers.get('cf-ray')||crypto.randomUUID(),at);

const users=async(db:ChatD1Database,u:URL,p:ChatProfile)=>{
 const search=(u.searchParams.get('search')||'').trim().slice(0,80),n=limit(u.searchParams.get('limit'),20,50);
 try{
  const q=search
   ?db.prepare('SELECT id,full_name,role FROM profiles WHERE organization_id=? AND is_active=1 AND id<>? AND full_name LIKE ? ORDER BY full_name COLLATE NOCASE LIMIT ?').bind(p.organization_id,p.id,'%'+search+'%',n)
   :db.prepare('SELECT id,full_name,role FROM profiles WHERE organization_id=? AND is_active=1 AND id<>? ORDER BY full_name COLLATE NOCASE LIMIT ?').bind(p.organization_id,p.id,n);
  const rows=await q.all<{id:string;full_name:string|null;role:string}>();
  return json({ok:true,users:rows.results.map(x=>({id:x.id,full_name:x.full_name||'کاربر بدون نام',role:x.role})),limit:n});
 }catch{return fail('CHAT_DIRECTORY_UNAVAILABLE',503);}
};
const conversations=async(db:ChatD1Database,u:URL,p:ChatProfile)=>{
 const n=limit(u.searchParams.get('limit'),50,100);
 try{
  const rows=await db.prepare(
   'SELECT c.id,c.organization_id,c.type,c.title,c.created_by,c.created_at,c.updated_at,'+
   '(SELECT p.full_name FROM chat_conversation_members other_member LEFT JOIN profiles p ON p.id=other_member.user_id AND p.organization_id=other_member.organization_id WHERE other_member.conversation_id=c.id AND other_member.organization_id=c.organization_id AND other_member.user_id<>? AND other_member.left_at IS NULL LIMIT 1) AS direct_partner_name,'+
   'm.role AS member_role,'+
   '(SELECT COUNT(*) FROM chat_conversation_members cm WHERE cm.conversation_id=c.id AND cm.left_at IS NULL) AS member_count,'+
   '(SELECT COUNT(*) FROM chat_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL AND x.sender_id<>? AND (m.last_read_at IS NULL OR x.created_at>m.last_read_at)) AS unread_count,'+
   '(SELECT x.id FROM chat_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_id,'+
   '(SELECT x.body FROM chat_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_body,'+
   '(SELECT x.created_at FROM chat_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_created_at '+
   'FROM chat_conversations c JOIN chat_conversation_members m ON m.conversation_id=c.id AND m.organization_id=c.organization_id '+
   'WHERE c.organization_id=? AND c.deleted_at IS NULL AND m.user_id=? AND m.left_at IS NULL '+
   'ORDER BY COALESCE(last_message_created_at,c.updated_at) DESC,c.id DESC LIMIT ?',
  ).bind(p.id,p.id,p.organization_id,p.id,n).all<ConversationRow&Record<string,unknown>>();
  return json({ok:true,conversations:rows.results,limit:n});
 }catch{return fail('CHAT_CONVERSATIONS_UNAVAILABLE',503);}
};
const createConversation=async(r:Request,db:ChatD1Database,p:ChatProfile)=>{
 const b=await readBody(r);if(b instanceof Response)return b;
 if(b.type!=='direct'&&b.type!=='group')return fail('INVALID_CONVERSATION_TYPE',422);
 if(!uuid(b.clientUuid))return fail('INVALID_CLIENT_UUID',422);
 if(!Array.isArray(b.memberIds)||b.memberIds.length<1||b.memberIds.length>MEMBER_LIMIT||b.memberIds.some(x=>typeof x!=='string'||!x.trim()||x.length>128))return fail('INVALID_MEMBERS',422);
 const ids=[...new Set((b.memberIds as string[]).map(x=>x.trim()))];
 if(ids.length!==b.memberIds.length||ids.includes(p.id))return fail('INVALID_MEMBERS',422);
 if(b.type==='direct'&&ids.length!==1)return fail('DIRECT_CHAT_REQUIRES_ONE_MEMBER',422);
 const title=b.type==='group'?clean(b.title,160):null;
 if(b.type==='group'&&!title)return fail('INVALID_GROUP_TITLE',422);
 try{
  const replay=await db.prepare('SELECT id FROM chat_conversations WHERE organization_id=? AND created_by=? AND client_uuid=? AND deleted_at IS NULL LIMIT 1').bind(p.organization_id,p.id,b.clientUuid).first<{id:string}>();
  if(replay){const visible=await getConversation(db,replay.id,p);return visible?json({ok:true,conversation:visible,replayed:true}):fail('CHAT_IDEMPOTENCY_CONFLICT',409);}
  const valid=await db.prepare('SELECT id FROM profiles WHERE organization_id=? AND is_active=1 AND id IN ('+ids.map(()=>'?').join(',')+')').bind(p.organization_id,...ids).all<{id:string}>();
  const allowed=new Set(valid.results.map(x=>x.id));if(ids.some(x=>!allowed.has(x)))return fail('CHAT_MEMBER_NOT_FOUND',404);
  if(b.type==='direct'){
   const old=await db.prepare('SELECT c.id FROM chat_conversations c JOIN chat_conversation_members a ON a.conversation_id=c.id AND a.user_id=? AND a.left_at IS NULL JOIN chat_conversation_members z ON z.conversation_id=c.id AND z.user_id=? AND z.left_at IS NULL WHERE c.organization_id=? AND c.type=\'direct\' AND c.deleted_at IS NULL AND (SELECT COUNT(*) FROM chat_conversation_members x WHERE x.conversation_id=c.id AND x.left_at IS NULL)=2 LIMIT 1').bind(p.id,ids[0],p.organization_id).first<{id:string}>();
   if(old){const visible=await getConversation(db,old.id,p);return visible?json({ok:true,conversation:visible,reused:true}):fail('CHAT_CONVERSATION_UNAVAILABLE',503);}
  }
  const at=new Date().toISOString(),id=crypto.randomUUID();
  const batch:ChatD1Statement[]=[
   db.prepare('INSERT INTO chat_conversations ('+CONV_COLS+') VALUES (?,?,?,?,?,?,?,?,?)').bind(id,p.organization_id,b.type,title,p.id,b.clientUuid,at,at,null),
   db.prepare('INSERT INTO chat_conversation_members (id,organization_id,conversation_id,user_id,role,joined_at,left_at,last_read_at,muted_until) VALUES (?,?,?,?,?,?,NULL,NULL,NULL)').bind(crypto.randomUUID(),p.organization_id,id,p.id,'creator',at),
   ...ids.map(userId=>db.prepare('INSERT INTO chat_conversation_members (id,organization_id,conversation_id,user_id,role,joined_at,left_at,last_read_at,muted_until) VALUES (?,?,?,?,?,?,NULL,NULL,NULL)').bind(crypto.randomUUID(),p.organization_id,id,userId,'member',at)),
   audit(db,r,p,'create','chat_conversation',id,null,{type:b.type,title,memberIds:[p.id,...ids]},at),
  ];
  await db.batch(batch);const saved=await getConversation(db,id,p);
  return saved?json({ok:true,conversation:saved},201):fail('CHAT_CREATE_NOT_CONFIRMED',500);
 }catch{return fail('CHAT_CONVERSATION_CREATE_FAILED',500);}
};
const messages=async(db:ChatD1Database,u:URL,id:string,p:ChatProfile)=>{
 try{
  if(!await getConversation(db,id,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
  const n=limit(u.searchParams.get('limit'),50,100),before=u.searchParams.get('beforeCreatedAt'),beforeId=u.searchParams.get('beforeId');
  if(Boolean(before)!==Boolean(beforeId)||(before&&!Number.isFinite(Date.parse(before)))||(beforeId&&beforeId.length>128))return fail('INVALID_CHAT_CURSOR',400);
  const clause=before&&beforeId?' AND (m.created_at<? OR (m.created_at=? AND m.id<?))':'';
  const v:unknown[]=[p.organization_id,id];if(before&&beforeId){const at=new Date(before).toISOString();v.push(at,at,beforeId);}v.push(n);
  const rows=await db.prepare('SELECT m.'+MSG_COLS.split(',').join(',m.')+',p.full_name AS sender_name FROM chat_messages m LEFT JOIN profiles p ON p.id=m.sender_id AND p.organization_id=m.organization_id WHERE m.organization_id=? AND m.conversation_id=? AND m.deleted_at IS NULL'+clause+' ORDER BY m.created_at DESC,m.id DESC LIMIT ?').bind(...v).all<MessageRow>();
  return json({ok:true,messages:rows.results.reverse(),limit:n,hasMore:rows.results.length===n});
 }catch{return fail('CHAT_MESSAGES_UNAVAILABLE',503);}
};
const sendMessage=async(r:Request,db:ChatD1Database,id:string,p:ChatProfile)=>{
 const b=await readBody(r);if(b instanceof Response)return b;
 if(typeof b.body!=='string'||!b.body.trim()||b.body.length>BODY_LIMIT)return fail('INVALID_MESSAGE_BODY',422);
 if(b.messageType!==undefined&&b.messageType!=='text')return fail('CHAT_TEXT_ONLY',422);
 if(!uuid(b.clientUuid))return fail('INVALID_CLIENT_UUID',422);
 const reply=b.replyToMessageId==null||b.replyToMessageId===''?null:clean(b.replyToMessageId,128);
 if(b.replyToMessageId&&!reply)return fail('INVALID_REPLY_ID',422);
 try{
  if(!await getConversation(db,id,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
  const old=await db.prepare('SELECT '+MSG_COLS+' FROM chat_messages WHERE organization_id=? AND conversation_id=? AND sender_id=? AND client_uuid=? LIMIT 1').bind(p.organization_id,id,p.id,b.clientUuid).first<MessageRow>();
  if(old)return json({ok:true,message:old,replayed:true});
  if(reply){
   const replied=await db.prepare('SELECT id FROM chat_messages WHERE id=? AND organization_id=? AND conversation_id=? AND deleted_at IS NULL LIMIT 1').bind(reply,p.organization_id,id).first<{id:string}>();
   if(!replied)return fail('CHAT_REPLY_NOT_FOUND',404);
  }
  const at=new Date().toISOString(),messageId=crypto.randomUUID(),text=b.body.trim();
  await db.batch([
   db.prepare('INSERT INTO chat_messages ('+MSG_COLS+') VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL)').bind(messageId,p.organization_id,id,p.id,b.clientUuid,'text',text,reply,at,at,null),
   db.prepare('UPDATE chat_conversations SET updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL').bind(at,id,p.organization_id),
   audit(db,r,p,'create','chat_message',messageId,null,{conversation_id:id,sender_id:p.id,message_type:'text',body:text,reply_to_message_id:reply},at),
  ]);
  const saved=await getMessage(db,messageId,p);return saved?json({ok:true,message:saved},201):fail('CHAT_MESSAGE_CREATE_NOT_CONFIRMED',500);
 }catch{return fail('CHAT_MESSAGE_CREATE_FAILED',500);}
};
const markRead=async(db:ChatD1Database,id:string,p:ChatProfile)=>{
 const at=new Date().toISOString();
 try{const result=await db.prepare('UPDATE chat_conversation_members SET last_read_at=? WHERE organization_id=? AND conversation_id=? AND user_id=? AND left_at IS NULL').bind(at,p.organization_id,id,p.id).run();
  return Number(result.meta?.changes||0)>0?json({ok:true,last_read_at:at}):fail('CHAT_CONVERSATION_NOT_FOUND',404);
 }catch{return fail('CHAT_READ_RECEIPT_FAILED',500);}
};
const patchMessage=async(r:Request,db:ChatD1Database,id:string,p:ChatProfile)=>{
 const b=await readBody(r);if(b instanceof Response)return b;
 if(Object.keys(b).some(k=>k!=='body'))return fail('PATCH_FIELD_NOT_ALLOWED',422);
 if(typeof b.body!=='string'||!b.body.trim()||b.body.length>BODY_LIMIT)return fail('INVALID_MESSAGE_BODY',422);
 try{const before=await getMessage(db,id,p);if(!before)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(before.sender_id!==p.id)return fail('CHAT_EDIT_FORBIDDEN',403);
  if(Date.now()-Date.parse(before.created_at)>15*60*1000)return fail('CHAT_EDIT_WINDOW_EXPIRED',409);
  const at=new Date().toISOString(),text=b.body.trim();
  await db.batch([
   db.prepare('UPDATE chat_messages SET body=?,updated_at=?,edited_at=? WHERE id=? AND organization_id=? AND sender_id=? AND deleted_at IS NULL').bind(text,at,at,id,p.organization_id,p.id),
   audit(db,r,p,'update','chat_message',id,before,{...before,body:text,updated_at:at,edited_at:at},at),
  ]);
  const saved=await getMessage(db,id,p);return saved?json({ok:true,message:saved}):fail('CHAT_MESSAGE_UPDATE_NOT_CONFIRMED',500);
 }catch{return fail('CHAT_MESSAGE_UPDATE_FAILED',500);}
};
const removeMessage=async(r:Request,db:ChatD1Database,id:string,p:ChatProfile)=>{
 try{const before=await getMessage(db,id,p);if(!before)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(before.sender_id!==p.id&&!['owner','admin'].includes(p.role))return fail('CHAT_DELETE_FORBIDDEN',403);
  const at=new Date().toISOString();
  await db.batch([
   db.prepare('UPDATE chat_messages SET body=NULL,deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL').bind(at,at,id,p.organization_id),
   audit(db,r,p,'delete','chat_message',id,before,{...before,body:null,deleted_at:at,updated_at:at},at),
  ]);
  const row=await db.prepare('SELECT deleted_at FROM chat_messages WHERE id=? AND organization_id=? LIMIT 1').bind(id,p.organization_id).first<{deleted_at:string|null}>();
  return row?.deleted_at?new Response(null,{status:204,headers:{'cache-control':'no-store, private'}}):fail('CHAT_MESSAGE_DELETE_NOT_CONFIRMED',500);
 }catch{return fail('CHAT_MESSAGE_DELETE_FAILED',500);}
};
export const handleChatApi=async(r:Request,db:ChatD1Database,u:URL,p:ChatProfile):Promise<Response>=>{
 if(!sameOrigin(r,u))return fail('ORIGIN_FORBIDDEN',403);
 if(!p.is_active||!p.id||!p.organization_id||!ROLES.has(p.role))return fail('FORBIDDEN',403);
 const path=u.pathname;
 if(path===ROOT+'/users'){if(r.method!=='GET')return fail('METHOD_NOT_ALLOWED',405);return users(db,u,p);}
 if(path===ROOT+'/conversations'||path===ROOT+'/conversations/'){
  if(r.method==='GET')return conversations(db,u,p);
  if(r.method==='POST'){if(!['owner','admin','broker'].includes(p.role))return fail('CHAT_CREATE_FORBIDDEN',403);return createConversation(r,db,p);}
  return fail('METHOD_NOT_ALLOWED',405);
 }
 const conv=path.match(/^\/api\/chat\/conversations\/([^/]+)\/(messages|read)$/);
 if(conv){
  let id:string;try{id=decodeURIComponent(conv[1]||'');}catch{return fail('INVALID_CONVERSATION_ID',400);}
  if(!id||id.length>128)return fail('INVALID_CONVERSATION_ID',400);
  if(conv[2]==='read'){
   if(r.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
   return await getConversation(db,id,p)?markRead(db,id,p):fail('CHAT_CONVERSATION_NOT_FOUND',404);
  }
  if(r.method==='GET')return messages(db,u,id,p);
  if(r.method==='POST')return sendMessage(r,db,id,p);
  return fail('METHOD_NOT_ALLOWED',405);
 }
 const msg=path.match(/^\/api\/chat\/messages\/([^/]+)$/);
 if(msg){
  let id:string;try{id=decodeURIComponent(msg[1]||'');}catch{return fail('INVALID_MESSAGE_ID',400);}
  if(!id||id.length>128)return fail('INVALID_MESSAGE_ID',400);
  if(r.method==='PATCH')return patchMessage(r,db,id,p);
  if(r.method==='DELETE')return removeMessage(r,db,id,p);
  return fail('METHOD_NOT_ALLOWED',405);
 }
 return fail('NOT_FOUND',404);
};
