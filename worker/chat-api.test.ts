import {describe,expect,it} from 'vitest';
import {handleChatApi,type ChatD1Database,type ChatD1Statement} from './chat-api';
type Conv={id:string;organization_id:string;type:'direct'|'group';title:string|null;created_by:string;client_uuid:string;created_at:string;updated_at:string;deleted_at:string|null};
type Member={id:string;organization_id:string;conversation_id:string;user_id:string;role:string;joined_at:string;left_at:string|null;last_read_at:string|null;muted_until:string|null};
type Message={id:string;organization_id:string;conversation_id:string;sender_id:string;client_uuid:string;message_type:'text';body:string|null;reply_to_message_id:string|null;created_at:string;updated_at:string;edited_at:string|null;deleted_at:string|null};
class Statement implements ChatD1Statement{
 values:unknown[]=[];
 constructor(readonly sql:string,private readonly db:FakeD1){}
 bind(...values:unknown[]){this.values=values;return this;}
 async first<T=Record<string,unknown>>(){return this.db.first<T>(this.sql,this.values);}
 async all<T=Record<string,unknown>>(){return this.db.all<T>(this.sql,this.values);}
 async run(){return{meta:{changes:this.db.run(this.sql,this.values)}};}
}
class FakeD1 implements ChatD1Database{
 profiles=[
  {id:'user-b',organization_id:'org-a',full_name:'کاربر دوم',role:'broker',is_active:1},
  {id:'user-c',organization_id:'org-b',full_name:'کاربر خارج از سازمان',role:'broker',is_active:1},
 ];
 conversations:Conv[]=[];members:Member[]=[];messages:Message[]=[];audits:Record<string,unknown>[]=[];
 prepare(sql:string){return new Statement(sql,this);}
 async batch(statements:ChatD1Statement[]){for(const s of statements as Statement[])this.run(s.sql,s.values);return[];}
 first<T>(sql:string,v:unknown[]):T|null{
  if(sql.includes('FROM chat_conversations')&&sql.includes('client_uuid=?')){
   const row=this.conversations.find(c=>c.organization_id===String(v[0])&&c.created_by===String(v[1])&&c.client_uuid===String(v[2])&&!c.deleted_at);
   return row?{id:row.id} as T:null;
  }
  if(sql.includes('FROM chat_conversations c JOIN chat_conversation_members m')){
   const c=this.conversations.find(x=>x.id===String(v[0])&&x.organization_id===String(v[1])&&!x.deleted_at);
   const m=this.members.find(x=>x.conversation_id===String(v[0])&&x.organization_id===String(v[1])&&x.user_id===String(v[2])&&!x.left_at);
   return c&&m?{...c,member_role:m.role} as T:null;
  }
  if(sql.includes('FROM chat_messages')&&sql.includes('client_uuid=?')){
   const row=this.messages.find(m=>m.organization_id===String(v[0])&&m.conversation_id===String(v[1])&&m.sender_id===String(v[2])&&m.client_uuid===String(v[3]));
   return row?{...row} as T:null;
  }
  if(sql.includes('FROM chat_messages m')&&sql.includes('chat_conversation_members mine')){
   const row=this.messages.find(m=>m.id===String(v[1])&&m.organization_id===String(v[2])&&!m.deleted_at&&
     this.members.some(x=>x.conversation_id===m.conversation_id&&x.user_id===String(v[0])&&!x.left_at));
   const profile=this.profiles.find(x=>x.id===row?.sender_id&&x.organization_id===row?.organization_id);
   return row?{...row,sender_name:profile?.full_name||null} as T:null;
  }
  if(sql.includes('SELECT deleted_at FROM chat_messages')){
   const row=this.messages.find(m=>m.id===String(v[0])&&m.organization_id===String(v[1]));
   return row?{deleted_at:row.deleted_at} as T:null;
  }
  if(sql.includes('SELECT id FROM chat_messages')){
   const row=this.messages.find(m=>m.id===String(v[0])&&m.organization_id===String(v[1])&&m.conversation_id===String(v[2])&&!m.deleted_at);
   return row?{id:row.id} as T:null;
  }
  if(sql.includes('FROM chat_conversations c JOIN chat_conversation_members a')){
   const row=this.conversations.find(c=>c.organization_id===String(v[2])&&c.type==='direct'&&!c.deleted_at&&
    this.members.some(m=>m.conversation_id===c.id&&m.user_id===String(v[0])&&!m.left_at)&&
    this.members.some(m=>m.conversation_id===c.id&&m.user_id===String(v[1])&&!m.left_at)&&
    this.members.filter(m=>m.conversation_id===c.id&&!m.left_at).length===2);
   return row?{id:row.id} as T:null;
  }
  throw new Error('Unexpected first query: '+sql);
 }
 async all<T>(sql:string,v:unknown[]){
  if(sql.includes('FROM profiles')&&sql.includes('id IN')){
   const rows=this.profiles.filter(p=>p.organization_id===String(v[0])&&p.is_active&&v.slice(1).map(String).includes(p.id));
   return{results:rows.map(p=>({id:p.id}) as T)};
  }
  if(sql.includes('FROM profiles')){
   const org=String(v[0]),exclude=String(v[1]);
   const search=sql.includes('full_name LIKE ?')?String(v[2]).replace(/%/g,''):'';
   const n=Number(v[v.length-1]);
   const rows=this.profiles.filter(p=>p.organization_id===org&&p.is_active&&p.id!==exclude&&p.full_name.includes(search)).slice(0,n);
   return{results:rows.map(p=>({id:p.id,full_name:p.full_name,role:p.role}) as T)};
  }
  if(sql.includes('FROM chat_messages m LEFT JOIN profiles')){
   const org=String(v[0]),conv=String(v[1]);
   let rows=this.messages.filter(m=>m.organization_id===org&&m.conversation_id===conv&&!m.deleted_at);
   if(sql.includes('m.created_at<?'))rows=rows.filter(m=>m.created_at<String(v[2])||(m.created_at===String(v[3])&&m.id<String(v[4])));
   rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
   rows=rows.slice(0,Number(v[v.length-1]));
   return{results:rows.reverse().map(m=>({...m,sender_name:this.profiles.find(p=>p.id===m.sender_id)?.full_name||null}) as T)};
  }
  if(sql.includes('FROM chat_conversations c JOIN chat_conversation_members m')){
   const org=String(v[1]),actor=String(v[2]),n=Number(v[3]);
   const rows=this.conversations.filter(c=>c.organization_id===org&&!c.deleted_at&&this.members.some(m=>m.conversation_id===c.id&&m.user_id===actor&&!m.left_at)).slice(0,n);
   return{results:rows.map(c=>({...c,member_role:this.members.find(m=>m.conversation_id===c.id&&m.user_id===actor)?.role}) as T)};
  }
  throw new Error('Unexpected all query: '+sql);
 }
 run(sql:string,v:unknown[]):number{
  if(sql.startsWith('INSERT INTO chat_conversations')){
   this.conversations.push({id:String(v[0]),organization_id:String(v[1]),type:String(v[2]) as Conv['type'],title:v[3] as string|null,
    created_by:String(v[4]),client_uuid:String(v[5]),created_at:String(v[6]),updated_at:String(v[7]),deleted_at:v[8] as string|null});return 1;
  }
  if(sql.startsWith('INSERT INTO chat_conversation_members')){
   this.members.push({id:String(v[0]),organization_id:String(v[1]),conversation_id:String(v[2]),user_id:String(v[3]),role:String(v[4]),
    joined_at:String(v[5]),left_at:null,last_read_at:null,muted_until:null});return 1;
  }
  if(sql.startsWith('INSERT INTO chat_messages')){
   this.messages.push({id:String(v[0]),organization_id:String(v[1]),conversation_id:String(v[2]),sender_id:String(v[3]),client_uuid:String(v[4]),
    message_type:'text',body:String(v[6]),reply_to_message_id:v[7] as string|null,created_at:String(v[8]),updated_at:String(v[9]),edited_at:null,deleted_at:null});return 1;
  }
  if(sql.startsWith('UPDATE chat_conversations SET updated_at')){
   const row=this.conversations.find(c=>c.id===String(v[1])&&c.organization_id===String(v[2])&&!c.deleted_at);if(!row)return 0;row.updated_at=String(v[0]);return 1;
  }
  if(sql.startsWith('UPDATE chat_conversation_members SET last_read_at')){
   const row=this.members.find(m=>m.organization_id===String(v[1])&&m.conversation_id===String(v[2])&&m.user_id===String(v[3])&&!m.left_at);if(!row)return 0;row.last_read_at=String(v[0]);return 1;
  }
  if(sql.startsWith('UPDATE chat_messages SET body=?')){
   const row=this.messages.find(m=>m.id===String(v[3])&&m.organization_id===String(v[4])&&m.sender_id===String(v[5])&&!m.deleted_at);
   if(!row)return 0;row.body=String(v[0]);row.updated_at=String(v[1]);row.edited_at=String(v[2]);return 1;
  }
  if(sql.startsWith('UPDATE chat_messages SET body=NULL')){
   const row=this.messages.find(m=>m.id===String(v[2])&&m.organization_id===String(v[3])&&!m.deleted_at);
   if(!row)return 0;row.body=null;row.deleted_at=String(v[0]);row.updated_at=String(v[1]);return 1;
  }
  if(sql.startsWith('INSERT INTO customs_os_audit_events')){
   this.audits.push({action:v[3],entity_type:v[4],entity_id:v[5],actor_user_id:v[2]});return 1;
  }
  throw new Error('Unexpected write: '+sql);
 }
}
const owner={id:'user-a',organization_id:'org-a',role:'owner',is_active:true};
const req=(method:string,path:string,body?:unknown,origin='https://stage.example')=>new Request('https://stage.example'+path,{
 method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},
 ...(body===undefined?{}:{body:JSON.stringify(body)}),
});
const seedConversation=(db:FakeD1)=>{const id='conversation-a',at='2026-11-29T10:00:00.000Z';
 db.conversations.push({id,organization_id:'org-a',type:'group',title:'عملیات',created_by:'user-a',client_uuid:'seed',created_at:at,updated_at:at,deleted_at:null});
 for(const userId of ['user-a','user-b'])db.members.push({id:'member-'+userId,organization_id:'org-a',conversation_id:id,user_id:userId,role:userId==='user-a'?'creator':'member',joined_at:at,left_at:null,last_read_at:null,muted_until:null});
 return id;
};
describe('Cloudflare D1 text-chat API',()=>{
 it('lists only active profiles from the authenticated organization',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/chat/users');
  const result=await handleChatApi(req('GET','/api/chat/users?search=دوم'),db,url,owner);
  const payload=await result.json() as {users:Array<{id:string}>};
  expect(result.status).toBe(200);expect(payload.users.map(x=>x.id)).toEqual(['user-b']);
 });
 it('creates tenant-scoped groups and is idempotent',async()=>{
  const db=new FakeD1(),path='/api/chat/conversations',url=new URL('https://stage.example'+path);
  const payload={type:'group',title:'گفتگوی عملیات',memberIds:['user-b'],clientUuid:'c0a80101-0000-4000-8000-000000000001'};
  const first=await handleChatApi(req('POST',path,payload),db,url,owner);
  expect(first.status).toBe(201);expect(db.conversations).toHaveLength(1);expect(db.members.map(m=>m.user_id).sort()).toEqual(['user-a','user-b']);
  const retry=await handleChatApi(req('POST',path,payload),db,url,owner);
  expect(retry.status).toBe(200);expect(db.conversations).toHaveLength(1);
  const foreign=await handleChatApi(req('POST',path,{...payload,clientUuid:'c0a80101-0000-4000-8000-000000000002',memberIds:['user-c']}),db,url,owner);
  expect(foreign.status).toBe(404);expect(db.conversations).toHaveLength(1);
 });
 it('sends only text messages to member conversations and persists idempotently',async()=>{
  const db=new FakeD1(),id=seedConversation(db),path='/api/chat/conversations/'+id+'/messages',url=new URL('https://stage.example'+path);
  const payload={body:'سلام، اسناد محموله آماده شد.',clientUuid:'c0a80101-0000-4000-8000-000000000003'};
  const first=await handleChatApi(req('POST',path,payload),db,url,owner);
  expect(first.status).toBe(201);expect(db.messages[0].body).toContain('اسناد محموله');
  const retry=await handleChatApi(req('POST',path,payload),db,url,owner);
  expect(retry.status).toBe(200);expect(db.messages).toHaveLength(1);
  const outsider={...owner,id:'user-outsider'};
  expect((await handleChatApi(req('GET',path),db,url,outsider)).status).toBe(404);
  expect((await handleChatApi(req('POST',path,{body:'file',messageType:'file',clientUuid:'c0a80101-0000-4000-8000-000000000004'}),db,url,owner)).status).toBe(422);
 });
 it('edits own messages, then soft-deletes them with audit history',async()=>{
  const db=new FakeD1(),id=seedConversation(db),path='/api/chat/conversations/'+id+'/messages';
  const sent=await handleChatApi(req('POST',path,{body:'نسخه اولیه',clientUuid:'c0a80101-0000-4000-8000-000000000005'}),db,new URL('https://stage.example'+path),owner);
  expect(sent.status).toBe(201);const messageId=db.messages[0].id;
  const editPath='/api/chat/messages/'+messageId;
  const edited=await handleChatApi(req('PATCH',editPath,{body:'نسخه اصلاح‌شده'}),db,new URL('https://stage.example'+editPath),owner);
  expect(edited.status).toBe(200);expect(db.messages[0].body).toBe('نسخه اصلاح‌شده');
  const deleted=await handleChatApi(req('DELETE',editPath),db,new URL('https://stage.example'+editPath),owner);
  expect(deleted.status).toBe(204);expect(db.messages[0].body).toBeNull();expect(db.messages[0].deleted_at).toBeTruthy();
  expect(db.audits.map(x=>x.entity_type)).toContain('chat_message');
 });
 it('exchanges text messages and read receipts between two authenticated members',async()=>{
  const db=new FakeD1(),path='/api/chat/conversations';
  const userB={id:'user-b',organization_id:'org-a',role:'broker',is_active:true};
  const created=await handleChatApi(req('POST',path,{
   type:'direct',memberIds:['user-b'],clientUuid:'c0a80101-0000-4000-8000-000000000007',
  }),db,new URL('https://stage.example'+path),owner);
  expect(created.status).toBe(201);
  const conversationId=db.conversations[0].id;
  const messagesPath=path+'/'+conversationId+'/messages';
  const first=await handleChatApi(req('POST',messagesPath,{
   body:'پیام اول از کاربر اول',clientUuid:'c0a80101-0000-4000-8000-000000000008',
  }),db,new URL('https://stage.example'+messagesPath),owner);
  expect(first.status).toBe(201);

  const receivedByB=await handleChatApi(req('GET',messagesPath),db,new URL('https://stage.example'+messagesPath),userB);
  const receivedPayload=await receivedByB.json() as {messages:Array<{sender_id:string;body:string|null}>};
  expect(receivedByB.status).toBe(200);
  expect(receivedPayload.messages).toHaveLength(1);
  expect(receivedPayload.messages[0].sender_id).toBe('user-a');
  expect(receivedPayload.messages[0].body).toBe('پیام اول از کاربر اول');

  const read=await handleChatApi(req('POST',path+'/'+conversationId+'/read'),db,new URL('https://stage.example'+path+'/'+conversationId+'/read'),userB);
  expect(read.status).toBe(200);
  expect(db.members.find((member)=>member.user_id==='user-b')?.last_read_at).toBeTruthy();

  const reply=await handleChatApi(req('POST',messagesPath,{
   body:'پاسخ از کاربر دوم',clientUuid:'c0a80101-0000-4000-8000-000000000009',
  }),db,new URL('https://stage.example'+messagesPath),userB);
  expect(reply.status).toBe(201);

  const receivedByA=await handleChatApi(req('GET',messagesPath),db,new URL('https://stage.example'+messagesPath),owner);
  const ownerPayload=await receivedByA.json() as {messages:Array<{sender_id:string;body:string|null}>};
  expect(receivedByA.status).toBe(200);
  const messagesBySender = new Map(ownerPayload.messages.map((message)=>[message.sender_id,message.body]));
  expect(messagesBySender.size).toBe(2);
  expect(messagesBySender.get('user-a')).toBe('پیام اول از کاربر اول');
  expect(messagesBySender.get('user-b')).toBe('پاسخ از کاربر دوم');
  expect(db.messages).toHaveLength(2);
 });
 it('rejects inactive users and cross-origin writes',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/chat/conversations');
  expect((await handleChatApi(req('GET',url.pathname),db,url,{...owner,is_active:false})).status).toBe(403);
  expect((await handleChatApi(req('POST',url.pathname,{type:'group',title:'x',memberIds:['user-b'],clientUuid:'c0a80101-0000-4000-8000-000000000006'},'https://attacker.example'),db,url,owner)).status).toBe(403);
 });
});
