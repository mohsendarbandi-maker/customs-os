import { processMessengerDeliveryOutbox } from './messenger-worker-gateway';
import type { MessengerWorkerEnv } from './messenger-worker-secrets';
export interface ChatV2Statement {
  bind(...values: unknown[]): ChatV2Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface ChatV2Database {
  prepare(sql: string): ChatV2Statement;
  batch(statements: ChatV2Statement[]): Promise<unknown[]>;
}
export interface ChatV2Profile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
  client_id: string | null;
  full_name?: string;
  phone?: string | null;
  directory?: Array<{ id: string; full_name: string | null; phone: string | null; role: string; client_id: string | null }>;
}
type Obj = Record<string, unknown>;
interface MessageRow extends Obj {
  id: string; organization_id: string; conversation_id: string; sender_id: string | null;
  client_uuid: string; message_type: string; body: string | null; reply_to_message_id: string | null;
  forwarded_from_message_id: string | null; thread_root_message_id: string | null;
  delivery_status: string; edited_at: string | null; deleted_at: string | null;
  deleted_for_all_at: string | null; created_at: string; updated_at: string;
  sender_name?: string | null; external_sender_name?: string | null;
}
const ROOT='/api/chat/v2';
const ROLES=new Set(['owner','admin','broker','accountant','warehouse','client']);
const MEMBER_ROLES=new Set(['creator','admin','member']);
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{
  'content-type':'application/json; charset=utf-8','cache-control':'no-store, private',
  'x-content-type-options':'nosniff','referrer-policy':'same-origin',
}});
const fail=(error:string,status:number,extra:Obj={})=>json({ok:false,error,...extra},status);
const isObject=(v:unknown):v is Obj=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const clean=(v:unknown,max:number):string|null=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():null;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const now=()=>new Date().toISOString();
const newId=()=>crypto.randomUUID();
const marks=(n:number)=>Array.from({length:n},()=>'?').join(',');
const getLimit=(raw:string|null,base:number,max:number)=>{const n=Number(raw);return raw&&Number.isSafeInteger(n)&&n>=1&&n<=max?n:base;};
const sameOrigin=(r:Request,u:URL)=>{const o=r.headers.get('origin');return(!o||o===u.origin)&&r.headers.get('sec-fetch-site')!=='cross-site';};
async function readObject(r:Request,max=20480):Promise<Obj|Response>{
  try{const raw=await r.text();if(new TextEncoder().encode(raw).byteLength>max)return fail('REQUEST_TOO_LARGE',413);
    const v:unknown=JSON.parse(raw);return isObject(v)?v:fail('INVALID_REQUEST',400);
  }catch{return fail('INVALID_JSON',400);}
}
function allowed(p:ChatV2Profile){return Boolean(p.id&&p.organization_id&&p.is_active&&ROLES.has(p.role));}
async function member(db:ChatV2Database,cid:string,p:ChatV2Profile){
  return db.prepare('SELECT id,role,last_read_at,muted_until FROM chat_v2_members WHERE organization_id=? AND conversation_id=? AND user_id=? AND left_at IS NULL AND deleted_at IS NULL LIMIT 1')
    .bind(p.organization_id,cid,p.id).first<{id:string;role:string;last_read_at:string|null;muted_until:string|null}>();
}
async function manage(db:ChatV2Database,cid:string,p:ChatV2Profile){
  const m=await member(db,cid,p);return Boolean(m&&(['owner','admin'].includes(p.role)||['creator','admin'].includes(m.role)));
}
async function messageRow(db:ChatV2Database,messageId:string,p:ChatV2Profile){
  return db.prepare(
    'SELECT m.*,p.full_name AS sender_name FROM chat_v2_messages m '+
    'JOIN chat_v2_members mine ON mine.conversation_id=m.conversation_id AND mine.organization_id=m.organization_id AND mine.user_id=? AND mine.left_at IS NULL AND mine.deleted_at IS NULL '+
    'LEFT JOIN profiles p ON p.id=m.sender_id AND p.organization_id=m.organization_id '+
    'WHERE m.id=? AND m.organization_id=? AND m.deleted_at IS NULL '+
    'AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=m.id AND us.user_id=? AND us.deleted_at IS NOT NULL) LIMIT 1',
  ).bind(p.id,messageId,p.organization_id,p.id).first<MessageRow>();
}
async function enrich(db:ChatV2Database,rows:MessageRow[],p:ChatV2Profile):Promise<MessageRow[]>{
  if(!rows.length)return [];
  const ids=rows.map(x=>x.id),inIds=marks(ids.length);
  const [a,r,pins,s,receipts]=await Promise.all([
    db.prepare('SELECT id,message_id,storage_path,original_name,mime_type,size_bytes,duration_seconds,waveform_json AS waveform,security_status,security_checked_at,security_error FROM chat_v2_attachments WHERE organization_id=? AND deleted_at IS NULL AND message_id IN ('+inIds+')').bind(p.organization_id,...ids).all<Obj>(),
    db.prepare('SELECT id,message_id,user_id,emoji,created_at FROM chat_v2_reactions WHERE organization_id=? AND message_id IN ('+inIds+') ORDER BY created_at').bind(p.organization_id,...ids).all<Obj>(),
    db.prepare('SELECT message_id FROM chat_v2_pins WHERE organization_id=? AND message_id IN ('+inIds+')').bind(p.organization_id,...ids).all<{message_id:string}>(),
    db.prepare('SELECT message_id,starred_at,deleted_at FROM chat_v2_user_states WHERE organization_id=? AND user_id=? AND message_id IN ('+inIds+')').bind(p.organization_id,p.id,...ids).all<{message_id:string;starred_at:string|null;deleted_at:string|null}>(),
    db.prepare('SELECT message_id,user_id,status,delivered_at,read_at,played_at FROM chat_v2_receipts WHERE organization_id=? AND message_id IN ('+inIds+')').bind(p.organization_id,...ids).all<Obj>(),
  ]);
  const group=(items:Obj[],key:string)=>{const m=new Map<string,Obj[]>();for(const x of items){const k=String(x[key]);const v=m.get(k)||[];v.push(x);m.set(k,v);}return m;};
  const am=group(a.results,'message_id'),rm=group(r.results,'message_id'),rec=group(receipts.results,'message_id');
  const pinSet=new Set(pins.results.map(x=>x.message_id));
  const starSet=new Set(s.results.filter(x=>x.starred_at&&!x.deleted_at).map(x=>x.message_id));
  const directory=new Map((p.directory||[]).map((user)=>[user.id,user.full_name]));
  return rows.map(x=>({...x,sender_name:x.external_sender_name??x.sender_name??directory.get(x.sender_id||'')??(x.sender_id===p.id?p.full_name:null),
    attachments:am.get(x.id)||[],reactions:rm.get(x.id)||[],receipts:rec.get(x.id)||[],
    pinned:pinSet.has(x.id),starred:starSet.has(x.id)}));
}
async function conversationRow(db:ChatV2Database,cid:string,p:ChatV2Profile){
  return db.prepare('SELECT c.*,m.role AS member_role,m.muted_until,m.last_read_at FROM chat_v2_conversations c JOIN chat_v2_members m ON m.conversation_id=c.id AND m.organization_id=c.organization_id WHERE c.id=? AND c.organization_id=? AND c.deleted_at IS NULL AND m.user_id=? AND m.left_at IS NULL AND m.deleted_at IS NULL LIMIT 1')
    .bind(cid,p.organization_id,p.id).first<Obj>();
}
async function listUsers(_db:ChatV2Database,u:URL,p:ChatV2Profile){
  const q=(u.searchParams.get('search')||u.searchParams.get('q')||'').trim().toLocaleLowerCase().slice(0,80);
  const n=getLimit(u.searchParams.get('limit'),30,100);
  const ownIds=new Set([p.id]);
  const users=(p.directory||[])
    .filter((user)=>!ownIds.has(user.id))
    .filter((user)=>!q||[user.full_name,user.phone,user.role].some((value)=>String(value||'').toLocaleLowerCase().includes(q)))
    .slice(0,n)
    .map((user)=>({id:user.id,full_name:user.full_name||'کاربر بدون نام',phone:user.phone??null,role:user.role}));
  return json({ok:true,users});
}
async function listConversations(db:ChatV2Database,p:ChatV2Profile){
  try{
    const rows=await db.prepare(
      'SELECT c.id AS conversation_id,c.type,c.title,c.updated_at,m.muted_until,'+
      '(SELECT x.id FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=x.id AND us.user_id=? AND us.deleted_at IS NOT NULL) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_id,'+
      '(SELECT x.body FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=x.id AND us.user_id=? AND us.deleted_at IS NOT NULL) ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_body,'+
      '(SELECT x.created_at FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_created_at,'+
      '(SELECT COUNT(*) FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL AND x.sender_id<>? AND (m.last_read_at IS NULL OR x.created_at>m.last_read_at) AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=x.id AND us.user_id=? AND us.deleted_at IS NOT NULL)) AS unread_count,'+
      '(SELECT p.id FROM chat_v2_members z LEFT JOIN profiles p ON p.id=z.user_id AND p.organization_id=z.organization_id WHERE z.conversation_id=c.id AND z.organization_id=c.organization_id AND z.user_id<>? AND z.left_at IS NULL AND z.deleted_at IS NULL LIMIT 1) AS display_user_id,'+
      '(SELECT p.full_name FROM chat_v2_members z LEFT JOIN profiles p ON p.id=z.user_id AND p.organization_id=z.organization_id WHERE z.conversation_id=c.id AND z.organization_id=c.organization_id AND z.user_id<>? AND z.left_at IS NULL AND z.deleted_at IS NULL LIMIT 1) AS display_name,'+
      '(SELECT p.phone FROM chat_v2_members z LEFT JOIN profiles p ON p.id=z.user_id AND p.organization_id=z.organization_id WHERE z.conversation_id=c.id AND z.organization_id=c.organization_id AND z.user_id<>? AND z.left_at IS NULL AND z.deleted_at IS NULL LIMIT 1) AS display_phone '+
      + '(SELECT conn.platform FROM messenger_worker_chats mc JOIN messenger_worker_connections conn ON conn.id=mc.connection_id AND conn.organization_id=mc.organization_id WHERE mc.organization_id=c.organization_id AND mc.conversation_id=c.id AND mc.enabled=1 AND mc.purpose=\\'inbox\\' AND conn.enabled=1 ORDER BY mc.updated_at DESC LIMIT 1) AS external_platform '+
      'FROM chat_v2_conversations c JOIN chat_v2_members m ON m.conversation_id=c.id AND m.organization_id=c.organization_id '+
      'WHERE c.organization_id=? AND c.deleted_at IS NULL AND c.hierarchy_kind=\'regular\' AND m.user_id=? AND m.left_at IS NULL AND m.deleted_at IS NULL ORDER BY COALESCE(last_message_created_at,c.updated_at) DESC,c.id DESC LIMIT 100',
    ).bind(p.id,p.id,p.id,p.id,p.id,p.id,p.id,p.organization_id,p.id).all<Obj>();
    const directory=new Map((p.directory||[]).map((user)=>[user.id,user]));
    const conversations=rows.results.map((row)=>{
      const person=directory.get(String(row.display_user_id||''));
      return {
        ...row,
        display_name: person?.full_name ?? row.display_name ?? null,
        display_phone: person?.phone ?? row.display_phone ?? null,
      };
    });
    return json({ok:true,conversations});
  }catch{return fail('CHAT_CONVERSATIONS_UNAVAILABLE',503);}
}
async function syncHierarchy(db:ChatV2Database,p:ChatV2Profile){
  if(p.role==='client'&&!p.client_id)return;
  const clients=await db.prepare('SELECT id,name FROM clients WHERE organization_id=? ORDER BY name COLLATE NOCASE').bind(p.organization_id).all<{id:string;name:string|null}>();
  const visible=p.role==='client'?clients.results.filter(x=>x.id===p.client_id):clients.results;
  const staffIds=(p.directory||[])
    .filter((user)=>['owner','admin','broker','accountant','warehouse'].includes(user.role))
    .map((user)=>user.id);
  if(!staffIds.includes(p.id))staffIds.push(p.id);
  const at=now();
  for(const client of visible){
    await db.prepare(
      'INSERT INTO chat_v2_conversations(id,organization_id,type,title,created_by,related_type,related_id,hierarchy_kind,cargo_owner_id,created_at,updated_at) VALUES(?,?,\'group\',?,?,\'cargo_owner\',?,\'owner_group\',?,?,?) ON CONFLICT DO NOTHING',
    ).bind(newId(),p.organization_id,client.name||'صاحب کالا',p.id,client.id,client.id,at,at).run();
    const owner=await db.prepare('SELECT id FROM chat_v2_conversations WHERE organization_id=? AND cargo_owner_id=? AND hierarchy_kind=\'owner_group\' AND deleted_at IS NULL LIMIT 1').bind(p.organization_id,client.id).first<{id:string}>();
    if(!owner)continue;
    const clientUsers=(p.directory||[])
      .filter((user)=>user.role==='client'&&user.client_id===client.id)
      .map((user)=>user.id);
    const ownerMemberIds=[...new Set([...staffIds,...clientUsers])];
    const ownerMembers=ownerMemberIds.map(userId=>db.prepare(
      'INSERT INTO chat_v2_members(id,organization_id,conversation_id,user_id,role,joined_at) VALUES(?,?,?,?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET left_at=NULL,deleted_at=NULL',
    ).bind(newId(),p.organization_id,owner.id,userId,userId===p.id?'creator':'member',at));
    if(ownerMembers.length)await db.batch(ownerMembers);
    const shipments=await db.prepare('SELECT id,display_name,bill_of_lading_no FROM shipments WHERE organization_id=? AND client_id=? ORDER BY created_at DESC').bind(p.organization_id,client.id).all<{id:string;display_name:string|null;bill_of_lading_no:string|null}>();
    const creates=shipments.results.map(s=>db.prepare(
      'INSERT INTO chat_v2_conversations(id,organization_id,type,title,created_by,related_type,related_id,parent_conversation_id,hierarchy_kind,cargo_owner_id,shipment_id,created_at,updated_at) VALUES(?,?,\'related\',?,?,\'shipment\',?,?,\'shipment_group\',?,?,?,?) ON CONFLICT DO NOTHING',
    ).bind(newId(),p.organization_id,s.display_name||s.bill_of_lading_no||'محموله',p.id,s.id,owner.id,client.id,s.id,at,at));
    if(creates.length)await db.batch(creates);
    const rooms=await db.prepare('SELECT id FROM chat_v2_conversations WHERE organization_id=? AND parent_conversation_id=? AND hierarchy_kind=\'shipment_group\' AND deleted_at IS NULL').bind(p.organization_id,owner.id).all<{id:string}>();
    const roomMembers:ChatV2Statement[]=[];
    for(const room of rooms.results)for(const userId of ownerMemberIds)roomMembers.push(db.prepare(
      'INSERT INTO chat_v2_members(id,organization_id,conversation_id,user_id,role,joined_at) VALUES(?,?,?,?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET left_at=NULL,deleted_at=NULL',
    ).bind(newId(),p.organization_id,room.id,userId,'member',at));
    if(roomMembers.length)await db.batch(roomMembers);
  }
}
async function listHierarchy(db:ChatV2Database,p:ChatV2Profile){
  try{
    await syncHierarchy(db,p);
    const rows=await db.prepare(
      'SELECT c.id AS conversation_id,c.type,c.title,c.updated_at,m.muted_until,'+
      '(SELECT x.id FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_id,'+
      '(SELECT x.body FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_body,'+
      '(SELECT x.created_at FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_message_created_at,'+
      '(SELECT COUNT(*) FROM chat_v2_messages x WHERE x.conversation_id=c.id AND x.organization_id=c.organization_id AND x.deleted_at IS NULL AND x.sender_id<>? AND (m.last_read_at IS NULL OR x.created_at>m.last_read_at)) AS unread_count,'+
      'c.hierarchy_kind,c.parent_conversation_id,c.cargo_owner_id,c.shipment_id,s.display_name AS shipment_display_name,s.bill_of_lading_no AS shipment_bl_number,s.current_status AS shipment_status '+
      'FROM chat_v2_conversations c JOIN chat_v2_members m ON m.conversation_id=c.id AND m.organization_id=c.organization_id LEFT JOIN shipments s ON s.id=c.shipment_id AND s.organization_id=c.organization_id '+
      'WHERE c.organization_id=? AND c.deleted_at IS NULL AND c.hierarchy_kind IN (\'owner_group\',\'shipment_group\') AND m.user_id=? AND m.left_at IS NULL AND m.deleted_at IS NULL '+
      'ORDER BY CASE WHEN c.hierarchy_kind=\'owner_group\' THEN 0 ELSE 1 END,c.title COLLATE NOCASE,c.updated_at DESC LIMIT 250',
    ).bind(p.id,p.organization_id,p.id).all<Obj>();
    return json({ok:true,conversations:rows.results});
  }catch{return fail('CHAT_HIERARCHY_UNAVAILABLE',503);}
}
async function listMessages(db:ChatV2Database,u:URL,cid:string,p:ChatV2Profile){
  try{
    if(!await member(db,cid,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
    const n=getLimit(u.searchParams.get('limit'),50,100);
    const after=u.searchParams.get('afterCreatedAt'),afterId=u.searchParams.get('afterId');
    const before=u.searchParams.get('beforeCreatedAt'),beforeId=u.searchParams.get('beforeId');
    if((Boolean(after)!==Boolean(afterId))||(Boolean(before)!==Boolean(beforeId)))return fail('INVALID_CHAT_CURSOR',400);
    if((after&&!Number.isFinite(Date.parse(after)))||(before&&!Number.isFinite(Date.parse(before))))return fail('INVALID_CHAT_CURSOR',400);
    let cursor='',order='DESC';const values:unknown[]=[p.organization_id,cid,p.id];
    if(after&&afterId){cursor=' AND (m.created_at>? OR (m.created_at=? AND m.id>?))';values.push(new Date(after).toISOString(),new Date(after).toISOString(),afterId);order='ASC';}
    else if(before&&beforeId){cursor=' AND (m.created_at<? OR (m.created_at=? AND m.id<?))';values.push(new Date(before).toISOString(),new Date(before).toISOString(),beforeId);}
    values.push(n);
    const result=await db.prepare(
      'SELECT m.*,p.full_name AS sender_name FROM chat_v2_messages m LEFT JOIN profiles p ON p.id=m.sender_id AND p.organization_id=m.organization_id '+
      'WHERE m.organization_id=? AND m.conversation_id=? AND m.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=m.id AND us.user_id=? AND us.deleted_at IS NOT NULL)'+
      cursor+' ORDER BY m.created_at '+order+',m.id '+order+' LIMIT ?',
    ).bind(...values).all<MessageRow>();
    const rows=order==='DESC'?result.results.reverse():result.results;
    return json({ok:true,messages:await enrich(db,rows,p),hasMore:rows.length===n});
  }catch{return fail('CHAT_MESSAGES_UNAVAILABLE',503);}
}
async function sendMessage(r:Request,db:ChatV2Database,cid:string,p:ChatV2Profile,env?:MessengerWorkerEnv){
  const messengerPortEnabled=env?.MESSENGER_PORT_ENABLED==='true';
  const b=await readObject(r);if(b instanceof Response)return b;
  if(!await member(db,cid,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
  const clientUuid=clean(b.p_client_uuid??b.clientUuid,64);
  const type=clean(b.p_message_type??b.messageType??'text',16);
  const body=b.p_body??b.body;
  const reply=clean(b.p_reply_to_message_id??b.replyToMessageId,128);
  const forward=clean(b.p_forwarded_from_message_id??b.forwardedFromMessageId,128);
  const thread=clean(b.p_thread_root_message_id??b.threadRootMessageId,128);
  if(!clientUuid||((b.p_client_uuid!==undefined||b.clientUuid!==undefined)&&!uuid(clientUuid)))return fail('INVALID_CLIENT_UUID',422);
  if(type==='file'||type==='voice')return fail('CHAT_MEDIA_ARCHIVE_NOT_CONFIGURED',503);
  if(type!=='text'||typeof body!=='string'||!body.trim()||body.length>8000)return fail('INVALID_MESSAGE_BODY',422);
  try{
    const replay=await db.prepare('SELECT * FROM chat_v2_messages WHERE organization_id=? AND conversation_id=? AND sender_id=? AND client_uuid=? LIMIT 1').bind(p.organization_id,cid,p.id,clientUuid).first<MessageRow>();
    if(replay)return json({ok:true,message:(await enrich(db,[replay],p))[0],replayed:true});
    if(reply&&!await db.prepare('SELECT id FROM chat_v2_messages WHERE id=? AND organization_id=? AND conversation_id=? AND deleted_at IS NULL LIMIT 1').bind(reply,p.organization_id,cid).first<{id:string}>())return fail('CHAT_REPLY_NOT_FOUND',404);
    if(forward&&!await messageRow(db,forward,p))return fail('CHAT_FORWARD_SOURCE_NOT_FOUND',404);
    const at=now(),mid=newId();
    const statements=[
      db.prepare('INSERT INTO chat_v2_messages(id,organization_id,conversation_id,sender_id,client_uuid,message_type,body,reply_to_message_id,forwarded_from_message_id,thread_root_message_id,delivery_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,\'sent\',?,?)').bind(mid,p.organization_id,cid,p.id,clientUuid,'text',body.trim(),reply,forward,thread,at,at),
      db.prepare('UPDATE chat_v2_conversations SET updated_at=? WHERE id=? AND organization_id=?').bind(at,cid,p.organization_id),
    ];
    if(messengerPortEnabled){
      statements.push(db.prepare(
        "INSERT OR IGNORE INTO messenger_worker_delivery_outbox " +
        "(id,organization_id,connection_id,messenger_chat_id,chat_message_id,external_chat_id,status,attempt_count,next_attempt_at,created_at,updated_at) " +
        "SELECT lower(hex(randomblob(16))),mc.organization_id,mc.connection_id,mc.id,?,mc.external_chat_id,'queued',0,?,?,? " +
        "FROM messenger_worker_chats mc JOIN messenger_worker_connections conn ON conn.id=mc.connection_id AND conn.organization_id=mc.organization_id " +
        "WHERE mc.organization_id=? AND mc.conversation_id=? AND mc.enabled=1 AND conn.enabled=1 " +
        "AND mc.purpose='inbox'"
      ).bind(mid,at,at,at,p.organization_id,cid));
    }
    await db.batch(statements);
    // Deliver mapped Telegram/Bale conversations immediately from the website chat.
    // The durable outbox remains the retry source if the provider is temporarily unavailable.
    if(messengerPortEnabled&&env) await processMessengerDeliveryOutbox(db,env,mid).catch(()=>undefined);
    const saved=await messageRow(db,mid,p);
    return saved?json({ok:true,message:(await enrich(db,[saved],p))[0]},201):fail('CHAT_MESSAGE_NOT_CONFIRMED',500);
  }catch{return fail('CHAT_MESSAGE_CREATE_FAILED',500);}
}
async function createConversation(r:Request,db:ChatV2Database,p:ChatV2Profile){
  const b=await readObject(r);if(b instanceof Response)return b;
  const type=clean(b.p_type??b.type,32),title=clean(b.p_title??b.title,160);
  const direct=clean(b.p_direct_user_id??b.directUserId,128);
  const acceptedTypes=['direct','group','company_channel','related','shared_company'];
  if(!type||!acceptedTypes.includes(type))return fail('INVALID_CONVERSATION_TYPE',422);
  if(type!=='direct'&&!title)return fail('INVALID_CONVERSATION_TITLE',422);
  if(!['owner','admin','broker'].includes(p.role))return fail('CHAT_CREATE_FORBIDDEN',403);
  const memberInput=Array.isArray(b.memberIds)?b.memberIds.filter((x):x is string=>typeof x==='string'):[];
  let targets=type==='direct'?(direct?[direct]:memberInput):memberInput;
  targets=[...new Set(targets)];
  if(type==='direct'&&targets.length!==1)return fail('DIRECT_CHAT_REQUIRES_ONE_MEMBER',422);
  if(targets.includes(p.id)||targets.length>30)return fail('INVALID_MEMBERS',422);
  const relatedType=clean(b.p_related_type??b.relatedType,64),relatedId=clean(b.p_related_id??b.relatedId,128);
  const sharedOrg=clean(b.p_shared_with_organization_id??b.sharedWithOrganizationId,128);
  const connectionId=clean(b.p_org_connection_id??b.orgConnectionId,128);
  if(type==='shared_company'){
    if(!sharedOrg||!connectionId)return fail('ORG_CONNECTION_REQUIRED',422);
    const accepted=await db.prepare('SELECT id FROM chat_v2_org_connections WHERE id=? AND status=\'accepted\' AND ((source_organization_id=? AND target_organization_id=?) OR (target_organization_id=? AND source_organization_id=?)) LIMIT 1').bind(connectionId,p.organization_id,sharedOrg,p.organization_id,sharedOrg).first<{id:string}>();
    if(!accepted)return fail('ORG_CONNECTION_NOT_ACCEPTED',403);
  }
  if(targets.length){
    const directoryIds=new Set((p.directory||[]).map((user)=>user.id));
    if(targets.some((target)=>!directoryIds.has(target)))return fail('CHAT_MEMBER_NOT_FOUND',404);
  }
  if(type==='direct'){
    const existing=await db.prepare('SELECT c.id FROM chat_v2_conversations c JOIN chat_v2_members a ON a.conversation_id=c.id AND a.user_id=? AND a.left_at IS NULL AND a.deleted_at IS NULL JOIN chat_v2_members z ON z.conversation_id=c.id AND z.user_id=? AND z.left_at IS NULL AND z.deleted_at IS NULL WHERE c.organization_id=? AND c.type=\'direct\' AND c.deleted_at IS NULL AND (SELECT COUNT(*) FROM chat_v2_members x WHERE x.conversation_id=c.id AND x.left_at IS NULL AND x.deleted_at IS NULL)=2 LIMIT 1').bind(p.id,targets[0],p.organization_id).first<{id:string}>();
    if(existing){const row=await conversationRow(db,existing.id,p);if(row)return json({ok:true,conversation:{...row,id:existing.id,conversation_id:existing.id},reused:true});}
  }
  const at=now(),cid=newId(),clientUuid=clean(b.clientUuid,64);
  const stmts:ChatV2Statement[]=[
    db.prepare('INSERT INTO chat_v2_conversations(id,organization_id,type,title,created_by,client_uuid,related_type,related_id,shared_with_organization_id,org_connection_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(cid,p.organization_id,type,type==='direct'?null:title,p.id,clientUuid,relatedType,relatedId,sharedOrg,connectionId,at,at),
    db.prepare('INSERT INTO chat_v2_members(id,organization_id,conversation_id,user_id,role,joined_at) VALUES(?,?,?,?,?,?)').bind(newId(),p.organization_id,cid,p.id,'creator',at),
  ];
  for(const uid of targets)stmts.push(db.prepare('INSERT INTO chat_v2_members(id,organization_id,conversation_id,user_id,role,joined_at) VALUES(?,?,?,?,?,?)').bind(newId(),p.organization_id,cid,uid,'member',at));
  try{
    await db.batch(stmts);const row=await conversationRow(db,cid,p);
    return row?json({ok:true,conversation:{...row,id:cid,conversation_id:cid}},201):fail('CHAT_CREATE_NOT_CONFIRMED',500);
  }catch{return fail('CHAT_CONVERSATION_CREATE_FAILED',500);}
}
async function addMember(r:Request,db:ChatV2Database,cid:string,p:ChatV2Profile){
  const b=await readObject(r);if(b instanceof Response)return b;
  if(!await manage(db,cid,p))return fail('CHAT_MEMBER_ADD_FORBIDDEN',403);
  const uid=clean(b.p_user_id??b.userId,128),role=clean(b.p_role??b.role??'member',16)||'member';
  if(!uid||uid===p.id||!MEMBER_ROLES.has(role))return fail('INVALID_MEMBER',422);
  if(!(p.directory||[]).some((user)=>user.id===uid))return fail('CHAT_MEMBER_NOT_FOUND',404);
  const at=now();
  try{
    await db.prepare('INSERT INTO chat_v2_members(id,organization_id,conversation_id,user_id,role,joined_at,left_at,deleted_at) VALUES(?,?,?,?,?,?,NULL,NULL) ON CONFLICT(conversation_id,user_id) DO UPDATE SET role=excluded.role,joined_at=excluded.joined_at,left_at=NULL,deleted_at=NULL').bind(newId(),p.organization_id,cid,uid,role,at).run();
    return json({ok:true,member:{conversation_id:cid,user_id:uid,role,joined_at:at}});
  }catch{return fail('CHAT_MEMBER_ADD_FAILED',500);}
}
async function editMessage(r:Request,db:ChatV2Database,mid:string,p:ChatV2Profile){
  const b=await readObject(r);if(b instanceof Response)return b;
  const body=b.p_body??b.body;if(typeof body!=='string'||!body.trim()||body.length>8000)return fail('INVALID_MESSAGE_BODY',422);
  const before=await messageRow(db,mid,p);if(!before)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(before.sender_id!==p.id)return fail('CHAT_EDIT_FORBIDDEN',403);
  if(Date.now()-Date.parse(before.created_at)>15*60*1000)return fail('CHAT_EDIT_WINDOW_EXPIRED',409);
  const at=now();
  try{
    await db.prepare('UPDATE chat_v2_messages SET body=?,updated_at=?,edited_at=? WHERE id=? AND organization_id=? AND sender_id=? AND deleted_at IS NULL').bind(body.trim(),at,at,mid,p.organization_id,p.id).run();
    const saved=await messageRow(db,mid,p);return saved?json({ok:true,message:(await enrich(db,[saved],p))[0]}):fail('CHAT_MESSAGE_UPDATE_FAILED',500);
  }catch{return fail('CHAT_MESSAGE_UPDATE_FAILED',500);}
}
async function deleteMessage(db:ChatV2Database,mid:string,p:ChatV2Profile,all:boolean){
  const before=await messageRow(db,mid,p);if(!before)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(all&&before.sender_id!==p.id&&!await manage(db,before.conversation_id,p))return fail('CHAT_DELETE_FORBIDDEN',403);
  const at=now();
  try{
    if(all)await db.prepare('UPDATE chat_v2_messages SET body=NULL,deleted_at=?,deleted_for_all_at=?,updated_at=? WHERE id=? AND organization_id=?').bind(at,at,at,mid,p.organization_id).run();
    else await db.prepare('INSERT INTO chat_v2_user_states(organization_id,message_id,user_id,deleted_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET deleted_at=excluded.deleted_at,updated_at=excluded.updated_at').bind(p.organization_id,mid,p.id,at,at).run();
    return json({ok:true});
  }catch{return fail('CHAT_MESSAGE_DELETE_FAILED',500);}
}
async function receipt(db:ChatV2Database,mid:string,p:ChatV2Profile,kind:'delivered'|'read'|'played'){
  const msg=await messageRow(db,mid,p);if(!msg)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(msg.sender_id===p.id)return json({ok:true,ignored:true});
  if(kind==='played'&&msg.message_type!=='voice')return fail('CHAT_MESSAGE_NOT_VOICE',422);
  const at=now(),status=kind==='read'?'read':'delivered';
  try{
    await db.prepare('INSERT INTO chat_v2_receipts(organization_id,message_id,user_id,status,delivered_at,read_at,played_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET status=CASE WHEN excluded.status=\'read\' THEN \'read\' ELSE chat_v2_receipts.status END,delivered_at=coalesce(chat_v2_receipts.delivered_at,excluded.delivered_at),read_at=coalesce(chat_v2_receipts.read_at,excluded.read_at),played_at=coalesce(chat_v2_receipts.played_at,excluded.played_at),updated_at=excluded.updated_at')
    .bind(p.organization_id,mid,p.id,status,at,kind==='read'?at:null,kind==='played'?at:null,at).run();
    return json({ok:true,[kind+'_at']:at});
  }catch{return fail('CHAT_RECEIPT_UPDATE_FAILED',500);}
}
async function markConversationRead(db:ChatV2Database,cid:string,mid:string|null,p:ChatV2Profile){
  if(!await member(db,cid,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
  const at=now();
  const target=mid?await db.prepare('SELECT created_at FROM chat_v2_messages WHERE id=? AND conversation_id=? AND organization_id=? AND deleted_at IS NULL LIMIT 1').bind(mid,cid,p.organization_id).first<{created_at:string}>():null;
  if(mid&&!target)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  const readAt=target?.created_at||at;
  try{
    const unseen=await db.prepare('SELECT id FROM chat_v2_messages WHERE organization_id=? AND conversation_id=? AND sender_id<>? AND deleted_at IS NULL AND created_at<=? LIMIT 100').bind(p.organization_id,cid,p.id,readAt).all<{id:string}>();
    const stmts:ChatV2Statement[]=[db.prepare('UPDATE chat_v2_members SET last_read_at=? WHERE organization_id=? AND conversation_id=? AND user_id=?').bind(readAt,p.organization_id,cid,p.id)];
    for(const row of unseen.results)stmts.push(db.prepare('INSERT INTO chat_v2_receipts(organization_id,message_id,user_id,status,delivered_at,read_at,updated_at) VALUES(?,?,?,\'read\',?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET status=\'read\',delivered_at=coalesce(chat_v2_receipts.delivered_at,excluded.delivered_at),read_at=excluded.read_at,updated_at=excluded.updated_at').bind(p.organization_id,row.id,p.id,at,at,at));
    await db.batch(stmts);return json({ok:true,last_read_at:readAt});
  }catch{return fail('CHAT_READ_RECEIPT_FAILED',500);}
}
async function mentions(db:ChatV2Database,mid:string,p:ChatV2Profile,userIds:string[]){
  const msg=await messageRow(db,mid,p);if(!msg||msg.sender_id!==p.id)return fail('CHAT_MENTION_FORBIDDEN',403);
  const ids=[...new Set(userIds)].filter(x=>x!==p.id);
  if(ids.length>30||ids.some(x=>!x||x.length>128))return fail('INVALID_MENTIONS',422);
  const valid=ids.length?await db.prepare('SELECT user_id FROM chat_v2_members WHERE organization_id=? AND conversation_id=? AND user_id IN ('+marks(ids.length)+') AND left_at IS NULL AND deleted_at IS NULL').bind(p.organization_id,msg.conversation_id,...ids).all<{user_id:string}>():{results:[] as {user_id:string}[]};
  if(valid.results.length!==ids.length)return fail('CHAT_MENTION_MEMBER_INVALID',422);
  const at=now(),stmts:ChatV2Statement[]=[db.prepare('DELETE FROM chat_v2_mentions WHERE organization_id=? AND message_id=?').bind(p.organization_id,mid)];
  for(const uid of ids)stmts.push(db.prepare('INSERT INTO chat_v2_mentions(organization_id,message_id,mentioned_user_id,created_at) VALUES(?,?,?,?)').bind(p.organization_id,mid,uid,at));
  await db.batch(stmts);return json({ok:true,count:ids.length});
}
async function toggleReaction(db:ChatV2Database,mid:string,p:ChatV2Profile,emoji:string){
  if(!emoji||emoji.length>16)return fail('INVALID_REACTION',422);
  if(!await messageRow(db,mid,p))return fail('CHAT_MESSAGE_NOT_FOUND',404);
  const old=await db.prepare('SELECT id FROM chat_v2_reactions WHERE organization_id=? AND message_id=? AND user_id=? AND emoji=? LIMIT 1').bind(p.organization_id,mid,p.id,emoji).first<{id:string}>();
  if(old){await db.prepare('DELETE FROM chat_v2_reactions WHERE id=? AND organization_id=?').bind(old.id,p.organization_id).run();return json({ok:true,active:false});}
  await db.prepare('INSERT INTO chat_v2_reactions(id,organization_id,message_id,user_id,emoji,created_at) VALUES(?,?,?,?,?,?)').bind(newId(),p.organization_id,mid,p.id,emoji,now()).run();
  return json({ok:true,active:true});
}
async function togglePin(db:ChatV2Database,mid:string,p:ChatV2Profile){
  const msg=await messageRow(db,mid,p);if(!msg)return fail('CHAT_MESSAGE_NOT_FOUND',404);
  if(!await manage(db,msg.conversation_id,p))return fail('CHAT_PIN_FORBIDDEN',403);
  const old=await db.prepare('SELECT message_id FROM chat_v2_pins WHERE organization_id=? AND message_id=? LIMIT 1').bind(p.organization_id,mid).first<{message_id:string}>();
  if(old){await db.prepare('DELETE FROM chat_v2_pins WHERE organization_id=? AND message_id=?').bind(p.organization_id,mid).run();return json({ok:true,active:false});}
  await db.prepare('INSERT INTO chat_v2_pins(organization_id,message_id,pinned_by,created_at) VALUES(?,?,?,?)').bind(p.organization_id,mid,p.id,now()).run();
  return json({ok:true,active:true});
}
async function toggleStar(db:ChatV2Database,mid:string,p:ChatV2Profile){
  if(!await messageRow(db,mid,p))return fail('CHAT_MESSAGE_NOT_FOUND',404);
  const old=await db.prepare('SELECT starred_at FROM chat_v2_user_states WHERE organization_id=? AND message_id=? AND user_id=? LIMIT 1').bind(p.organization_id,mid,p.id).first<{starred_at:string|null}>();
  const at=now(),active=!old?.starred_at;
  await db.prepare('INSERT INTO chat_v2_user_states(organization_id,message_id,user_id,starred_at,deleted_at,updated_at) VALUES(?,?,?,?,NULL,?) ON CONFLICT(message_id,user_id) DO UPDATE SET starred_at=excluded.starred_at,updated_at=excluded.updated_at').bind(p.organization_id,mid,p.id,active?at:null,at).run();
  return json({ok:true,active});
}
async function search(db:ChatV2Database,u:URL,p:ChatV2Profile){
  const term=clean(u.searchParams.get('q')??u.searchParams.get('query'),120);if(!term)return json({ok:true,results:[]});
  const cid=clean(u.searchParams.get('conversationId'),128);
  try{
    const rows=await db.prepare(
      'SELECT \'message\' AS kind,m.id,m.conversation_id,coalesce(c.title,p.full_name,\'گفتگو\') AS title,substr(m.body,1,240) AS snippet,m.created_at '+
      'FROM chat_v2_messages m JOIN chat_v2_members mine ON mine.conversation_id=m.conversation_id AND mine.organization_id=m.organization_id AND mine.user_id=? AND mine.left_at IS NULL AND mine.deleted_at IS NULL '+
      'JOIN chat_v2_conversations c ON c.id=m.conversation_id AND c.organization_id=m.organization_id LEFT JOIN profiles p ON p.id=m.sender_id AND p.organization_id=m.organization_id '+
      'WHERE m.organization_id=? AND m.deleted_at IS NULL AND m.body LIKE ? AND (? IS NULL OR m.conversation_id=?) '+
      'AND NOT EXISTS(SELECT 1 FROM chat_v2_user_states us WHERE us.message_id=m.id AND us.user_id=? AND us.deleted_at IS NOT NULL) ORDER BY m.created_at DESC LIMIT 30',
    ).bind(p.id,p.organization_id,'%'+term+'%',cid,cid,p.id).all<Obj>();
    return json({ok:true,results:rows.results});
  }catch{return fail('CHAT_SEARCH_UNAVAILABLE',503);}
}
async function receipts(db:ChatV2Database,u:URL,p:ChatV2Profile){
  const ids=(u.searchParams.get('ids')||'').split(',').map(x=>x.trim()).filter(Boolean).slice(0,100);
  if(!ids.length||ids.some(x=>x.length>128))return json({ok:true,receipts:[]});
  try{
    const rows=await db.prepare('SELECT r.message_id,r.user_id,r.status,r.delivered_at,r.read_at,r.played_at FROM chat_v2_receipts r JOIN chat_v2_messages msg ON msg.id=r.message_id AND msg.organization_id=r.organization_id JOIN chat_v2_members m ON m.conversation_id=msg.conversation_id AND m.organization_id=msg.organization_id AND m.user_id=? AND m.left_at IS NULL AND m.deleted_at IS NULL WHERE r.organization_id=? AND r.message_id IN ('+marks(ids.length)+')').bind(p.id,p.organization_id,...ids).all<Obj>();
    return json({ok:true,receipts:rows.results});
  }catch{return fail('CHAT_RECEIPTS_UNAVAILABLE',503);}
}
async function connections(db:ChatV2Database,p:ChatV2Profile){
  try{
    const rows=await db.prepare('SELECT c.*,s.name AS source_name,t.name AS target_name FROM chat_v2_org_connections c LEFT JOIN organizations s ON s.id=c.source_organization_id LEFT JOIN organizations t ON t.id=c.target_organization_id WHERE c.source_organization_id=? OR c.target_organization_id=? ORDER BY c.created_at DESC LIMIT 100').bind(p.organization_id,p.organization_id).all<Obj>();
    return json({ok:true,connections:rows.results});
  }catch{return fail('CHAT_ORG_CONNECTIONS_UNAVAILABLE',503);}
}
async function createConnection(r:Request,db:ChatV2Database,p:ChatV2Profile){
  const b=await readObject(r);if(b instanceof Response)return b;
  const target=clean(b.targetOrganizationId??b.target_organization_id,128),rel=clean(b.relationshipType??b.relationship_type??'business_partner',64)||'business_partner';
  if(!target||target===p.organization_id)return fail('INVALID_ORGANIZATION',422);
  if(!await db.prepare('SELECT id FROM organizations WHERE id=? AND is_active=1 LIMIT 1').bind(target).first<{id:string}>())return fail('ORGANIZATION_NOT_FOUND',404);
  const exists=await db.prepare('SELECT id FROM chat_v2_org_connections WHERE status IN (\'pending\',\'accepted\') AND ((source_organization_id=? AND target_organization_id=?) OR (source_organization_id=? AND target_organization_id=?)) LIMIT 1').bind(p.organization_id,target,target,p.organization_id).first<{id:string}>();
  if(exists)return fail('ORG_CONNECTION_EXISTS',409,{id:exists.id});
  const at=now(),cid=newId();
  await db.prepare('INSERT INTO chat_v2_org_connections(id,source_organization_id,target_organization_id,relationship_type,status,requested_by,created_at,updated_at) VALUES(?,?,?, ?,\'pending\',?,?,?)').bind(cid,p.organization_id,target,rel,p.id,at,at).run();
  return json({ok:true,connection:{id:cid,source_organization_id:p.organization_id,target_organization_id:target,relationship_type:rel,status:'pending',requested_by:p.id,accepted_by:null,created_at:at,updated_at:at}},201);
}
async function connectionAction(db:ChatV2Database,cid:string,p:ChatV2Profile,action:'accept'|'cancel'){
  if(!['owner','admin'].includes(p.role))return fail('ORG_CONNECTION_FORBIDDEN',403);
  const row=await db.prepare('SELECT * FROM chat_v2_org_connections WHERE id=? AND status=\'pending\' AND (source_organization_id=? OR target_organization_id=?) LIMIT 1').bind(cid,p.organization_id,p.organization_id).first<Obj>();
  if(!row)return fail('ORG_CONNECTION_NOT_FOUND',404);
  if(action==='accept'&&row.target_organization_id!==p.organization_id)return fail('ORG_CONNECTION_ACCEPT_FORBIDDEN',403);
  if(action==='cancel'&&row.source_organization_id!==p.organization_id)return fail('ORG_CONNECTION_CANCEL_FORBIDDEN',403);
  const at=now(),status=action==='accept'?'accepted':'cancelled',accepted=action==='accept'?p.id:null;
  await db.prepare('UPDATE chat_v2_org_connections SET status=?,accepted_by=?,updated_at=? WHERE id=? AND status=\'pending\'').bind(status,accepted,at,cid).run();
  return json({ok:true,connection:{...row,status,accepted_by:accepted,updated_at:at}});
}
async function shareShipment(r:Request,db:ChatV2Database,cid:string,sid:string,p:ChatV2Profile){
  const b=await readObject(r);if(b instanceof Response)return b;
  if(!await member(db,cid,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
  if(!await db.prepare('SELECT id FROM chat_v2_conversations WHERE id=? AND organization_id=? AND shipment_id=? AND hierarchy_kind=\'shipment_group\' AND deleted_at IS NULL LIMIT 1').bind(cid,p.organization_id,sid).first<{id:string}>())return fail('CHAT_SHIPMENT_CHANNEL_INVALID',403);
  if(!await db.prepare('SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(sid,p.organization_id).first<{id:string}>())return fail('SHIPMENT_NOT_FOUND',404);
  const status=clean(b.status??b.p_status,120)||'نامشخص',note=clean(b.note??b.p_note,1000);
  const text='📦 به‌روزرسانی محموله\nوضعیت: '+status+(note?'\nتوضیح: '+note:'');
  const at=now(),mid=newId();
  await db.batch([
    db.prepare('INSERT INTO chat_v2_messages(id,organization_id,conversation_id,sender_id,client_uuid,message_type,body,delivery_status,created_at,updated_at) VALUES(?,?,?,?,?,\'system\',?,\'sent\',?,?)').bind(mid,p.organization_id,cid,p.id,newId(),text,at,at),
    db.prepare('UPDATE chat_v2_conversations SET updated_at=? WHERE id=? AND organization_id=?').bind(at,cid,p.organization_id),
  ]);
  const saved=await messageRow(db,mid,p);
  return saved?json({ok:true,message:(await enrich(db,[saved],p))[0]},201):fail('CHAT_SHIPMENT_UPDATE_FAILED',500);
}
export async function handleChatV2Api(r:Request,db:ChatV2Database,u:URL,p:ChatV2Profile,env?:MessengerWorkerEnv):Promise<Response>{
  if(!sameOrigin(r,u))return fail('ORIGIN_FORBIDDEN',403);
  if(!allowed(p))return fail('FORBIDDEN',403);
  const path=u.pathname;
  if(path===ROOT+'/health'&&r.method==='GET'){
    try{await db.prepare('SELECT id FROM chat_v2_conversations LIMIT 1').first<{id:string}>();return json({ok:true,api:'chat-v2',database:'d1',media_archive:'not_configured'});}
    catch{return fail('CHAT_V2_SCHEMA_NOT_READY',503);}
  }
  if(path===ROOT+'/users'&&r.method==='GET')return listUsers(db,u,p);
  if(path===ROOT+'/conversations'||path===ROOT+'/conversations/'){
    if(r.method==='GET')return listConversations(db,p);
    if(r.method==='POST')return createConversation(r,db,p);
    return fail('METHOD_NOT_ALLOWED',405);
  }
  if(path===ROOT+'/hierarchy'&&r.method==='GET')return listHierarchy(db,p);
  if(path===ROOT+'/receipts'&&r.method==='GET')return receipts(db,u,p);
  if(path===ROOT+'/search'&&r.method==='GET')return search(db,u,p);
  if(path===ROOT+'/org-connections'){
    if(r.method==='GET')return connections(db,p);
    if(r.method==='POST')return createConnection(r,db,p);
    return fail('METHOD_NOT_ALLOWED',405);
  }
  if(path===ROOT+'/focus'){
    if(r.method==='DELETE'){await db.prepare('DELETE FROM chat_v2_focus WHERE organization_id=? AND user_id=?').bind(p.organization_id,p.id).run();return json({ok:true});}
    if(r.method==='POST'){
      const b=await readObject(r);if(b instanceof Response)return b;
      const cid=clean(b.conversationId??b.conversation_id,128);
      if(cid&&!await member(db,cid,p))return fail('CHAT_CONVERSATION_NOT_FOUND',404);
      await db.prepare('INSERT INTO chat_v2_focus(organization_id,user_id,conversation_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET conversation_id=excluded.conversation_id,updated_at=excluded.updated_at').bind(p.organization_id,p.id,cid,now()).run();
      return json({ok:true});
    }
    return fail('METHOD_NOT_ALLOWED',405);
  }
  const conversation=path.match(/^\/api\/chat\/v2\/conversations\/([^/]+)(?:\/(messages|members|read))?$/);
  if(conversation){
    let cid:string;try{cid=decodeURIComponent(conversation[1]||'');}catch{return fail('INVALID_CONVERSATION_ID',400);}
    if(!cid||cid.length>128)return fail('INVALID_CONVERSATION_ID',400);
    const action=conversation[2]||'';
    if(!action&&r.method==='GET'){const row=await conversationRow(db,cid,p);return row?json({ok:true,conversation:{...row,conversation_id:cid}}):fail('CHAT_CONVERSATION_NOT_FOUND',404);}
    if(action==='members'&&r.method==='POST')return addMember(r,db,cid,p);
    if(action==='read'&&r.method==='POST'){const b=await readObject(r);if(b instanceof Response)return b;return markConversationRead(db,cid,clean(b.messageId??b.message_id,128),p);}
    if(action==='messages'&&r.method==='GET')return listMessages(db,u,cid,p);
    if(action==='messages'&&r.method==='POST')return sendMessage(r,db,cid,p,env);
    return fail('METHOD_NOT_ALLOWED',405);
  }
  const msg=path.match(/^\/api\/chat\/v2\/messages\/([^/]+)(?:\/(mentions|delivered|read|played|reactions|pin|star|forward))?$/);
  if(msg){
    let mid:string;try{mid=decodeURIComponent(msg[1]||'');}catch{return fail('INVALID_MESSAGE_ID',400);}
    if(!mid||mid.length>128)return fail('INVALID_MESSAGE_ID',400);
    const action=msg[2]||'';
    if(!action&&r.method==='GET'){const row=await messageRow(db,mid,p);return row?json({ok:true,message:(await enrich(db,[row],p))[0]}):fail('CHAT_MESSAGE_NOT_FOUND',404);}
    if(!action&&r.method==='PATCH')return editMessage(r,db,mid,p);
    if(!action&&r.method==='DELETE')return deleteMessage(db,mid,p,false);
    if(action==='mentions'&&r.method==='POST'){
      const b=await readObject(r);if(b instanceof Response)return b;
      const input=b.userIds??b.p_user_ids,ids=Array.isArray(input)?input:[];
      if(ids.some(x=>typeof x!=='string'))return fail('INVALID_MENTIONS',422);
      return mentions(db,mid,p,ids as string[]);
    }
    if(action==='delivered'&&r.method==='POST')return receipt(db,mid,p,'delivered');
    if(action==='read'&&r.method==='POST')return receipt(db,mid,p,'read');
    if(action==='played'&&r.method==='POST')return receipt(db,mid,p,'played');
    if(action==='reactions'&&r.method==='POST'){const b=await readObject(r);if(b instanceof Response)return b;const emoji=clean(b.emoji??b.p_emoji,16);return emoji?toggleReaction(db,mid,p,emoji):fail('INVALID_REACTION',422);}
    if(action==='pin'&&r.method==='POST')return togglePin(db,mid,p);
    if(action==='star'&&r.method==='POST')return toggleStar(db,mid,p);
    if(action==='forward'&&r.method==='POST'){
      const b=await readObject(r);if(b instanceof Response)return b;
      const target=clean(b.targetConversationId??b.p_target_conversation_id,128),client=clean(b.clientUuid??b.p_client_uuid,64);
      if(!target||!client)return fail('INVALID_FORWARD',422);
      const source=await messageRow(db,mid,p);
      if(!source||!await member(db,target,p))return fail('CHAT_FORWARD_FORBIDDEN',403);
      if(source.message_type!=='text'&&source.message_type!=='system')return fail('CHAT_FORWARD_MEDIA_NOT_AVAILABLE',503);
      const at=now(),newMessage=newId();
      await db.batch([
        db.prepare('INSERT INTO chat_v2_messages(id,organization_id,conversation_id,sender_id,client_uuid,message_type,body,forwarded_from_message_id,delivery_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,\'sent\',?,?)').bind(newMessage,p.organization_id,target,p.id,client,source.message_type,source.body,source.id,at,at),
        db.prepare('UPDATE chat_v2_conversations SET updated_at=? WHERE id=? AND organization_id=?').bind(at,target,p.organization_id),
      ]);
      const saved=await messageRow(db,newMessage,p);
      return saved?json({ok:true,message:(await enrich(db,[saved],p))[0]},201):fail('CHAT_FORWARD_FAILED',500);
    }
    return fail('METHOD_NOT_ALLOWED',405);
  }
  if(path===ROOT+'/messages/delete-for-all'&&r.method==='POST'){
    const b=await readObject(r);if(b instanceof Response)return b;
    const mid=clean(b.messageId??b.p_message_id,128);return mid?deleteMessage(db,mid,p,true):fail('INVALID_MESSAGE_ID',422);
  }
  const con=path.match(/^\/api\/chat\/v2\/org-connections\/([^/]+)\/(accept|cancel)$/);
  if(con&&r.method==='POST'){let cid:string;try{cid=decodeURIComponent(con[1]||'');}catch{return fail('INVALID_ORG_CONNECTION_ID',400);}return connectionAction(db,cid,p,con[2] as 'accept'|'cancel');}
  const shipment=path.match(/^\/api\/chat\/v2\/conversations\/([^/]+)\/shipments\/([^/]+)\/share-update$/);
  if(shipment&&r.method==='POST'){let cid:string,sid:string;try{cid=decodeURIComponent(shipment[1]||'');sid=decodeURIComponent(shipment[2]||'');}catch{return fail('INVALID_SHIPMENT_CHANNEL',400);}return shareShipment(r,db,cid,sid,p);}
  return fail('NOT_FOUND',404);
}
