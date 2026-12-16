import { rawPayload, sendPushNotification, WebPushError } from '@mmmike/web-push/send';

export interface PushD1Statement {
  bind(...values: unknown[]): PushD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PushD1Database { prepare(sql: string): PushD1Statement; }
export interface PushD1Profile { id: string; organization_id: string; role: string; is_active: boolean; }
export interface PushWorkerEnv {
  CHAT_PUSH_PORT_ENABLED?: string;
  CRON_SEND_CHAT_PUSH_ENABLED?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}
type Row = Record<string, unknown>;
type Sender = typeof sendPushNotification;
const ROOT = '/api/push';
const ROLES = new Set(['owner','admin','broker','accountant','warehouse','client']);
const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'cache-control':'no-store, private', 'x-content-type-options':'nosniff', 'referrer-policy':'same-origin' },
});
const fail = (error: string, status = 400) => json({ok:false,error},status);
const now = () => new Date().toISOString();
const afterMinutes = (n: number) => new Date(Date.now()+n*60_000).toISOString();
const clean = (x: unknown, max: number) => typeof x === 'string' ? x.replaceAll(String.fromCharCode(0),'').trim().slice(0,max) : '';
const b64url = (x: string, min=16, max=2048) => x.length>=min && x.length<=max && /^[A-Za-z0-9_-]+$/.test(x);
const sameOrigin = (r:Request,u:URL) => { const o=r.headers.get('origin'); return (!o||o===u.origin)&&r.headers.get('sec-fetch-site')!=='cross-site'; };

function vapid(env:PushWorkerEnv) {
  const publicKey=clean(env.VAPID_PUBLIC_KEY,256), privateKey=clean(env.VAPID_PRIVATE_KEY,256), subject=clean(env.VAPID_SUBJECT,300);
  if (!b64url(publicKey,80,256)||!b64url(privateKey,40,256)||!(subject.startsWith('mailto:')||subject.startsWith('https://'))) return null;
  return {publicKey,privateKey,subject};
}
async function bodyJson(r:Request):Promise<Row|Response> {
  const raw=await r.text();
  if(new TextEncoder().encode(raw).byteLength>16384)return fail('REQUEST_TOO_LARGE',413);
  try { const v:unknown=raw?JSON.parse(raw):{}; return v&&typeof v==='object'&&!Array.isArray(v)?v as Row:fail('INVALID_JSON',400); }
  catch{return fail('INVALID_JSON',400);}
}

async function upsertSubscription(db:PushD1Database,p:PushD1Profile,b:Row) {
  const endpoint=clean(b.endpoint,2048), p256dh=clean(b.p256dh,256), auth=clean(b.auth,256);
  const agent=clean(b.userAgent??b.user_agent,500), platform=clean(b.platform,24)||'web';
  if(!endpoint.startsWith('https://')||!b64url(p256dh,32,256)||!b64url(auth,16,256))return fail('INVALID_PUSH_SUBSCRIPTION',422);
  if(!['ios','android','windows','macos','linux','web','desktop'].includes(platform))return fail('INVALID_PUSH_PLATFORM',422);
  const current=await db.prepare('SELECT id,organization_id,user_id FROM push_subscriptions WHERE endpoint=? LIMIT 1')
    .bind(endpoint).first<{id:string;organization_id:string;user_id:string}>();
  if(current&&(current.organization_id!==p.organization_id||current.user_id!==p.id))return fail('PUSH_ENDPOINT_ALREADY_REGISTERED',409);
  const at=now();
  if(current){
    await db.prepare('UPDATE push_subscriptions SET p256dh=?,auth=?,user_agent=?,platform=?,last_seen_at=?,failure_count=0,is_active=1 WHERE id=? AND organization_id=? AND user_id=?')
      .bind(p256dh,auth,agent,platform,at,current.id,p.organization_id,p.id).run();
    return json({ok:true,id:current.id,updated:true});
  }
  const id=crypto.randomUUID();
  const result=await db.prepare('INSERT INTO push_subscriptions(id,organization_id,user_id,endpoint,p256dh,auth,user_agent,platform,created_at,last_seen_at,failure_count,is_active) VALUES(?,?,?,?,?,?,?,?,?,?,0,1)')
    .bind(id,p.organization_id,p.id,endpoint,p256dh,auth,agent,platform,at,at).run();
  return result.meta?.changes?json({ok:true,id,updated:false},201):fail('PUSH_SUBSCRIPTION_SAVE_FAILED',409);
}

export async function handlePushApi(
  request:Request, db:PushD1Database, url:URL, profile:PushD1Profile, env:PushWorkerEnv,
  sender:Sender=sendPushNotification,
):Promise<Response|null>{
  if(!url.pathname.startsWith(ROOT+'/'))return null;
  if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
  if(!profile.is_active||!profile.organization_id||!ROLES.has(profile.role))return fail('FORBIDDEN',403);
  if(request.method==='OPTIONS')return new Response(null,{status:204});
  if(env.CHAT_PUSH_PORT_ENABLED!=='true')return fail('CHAT_PUSH_PORT_DISABLED',503);

  if(url.pathname===ROOT+'/vapid-public-key'&&request.method==='GET'){
    const v=vapid(env); return v?json({ok:true,publicKey:v.publicKey}):fail('VAPID_NOT_CONFIGURED',503);
  }
  if(url.pathname===ROOT+'/subscriptions'&&request.method==='GET'){
    try{
      const rows=await db.prepare('SELECT id,endpoint,user_agent,platform,created_at,last_seen_at,last_success_at,failure_count,is_active FROM push_subscriptions WHERE organization_id=? AND user_id=? ORDER BY COALESCE(last_seen_at,created_at) DESC')
        .bind(profile.organization_id,profile.id).all<Row>();
      return json({ok:true,subscriptions:rows.results});
    }catch{return fail('PUSH_SUBSCRIPTIONS_UNAVAILABLE',503);}
  }
  if(url.pathname===ROOT+'/subscriptions'&&request.method==='POST'){
    const b=await bodyJson(request); if(b instanceof Response)return b;
    try{return await upsertSubscription(db,profile,b);}catch{return fail('PUSH_SUBSCRIPTION_SAVE_FAILED',503);}
  }
  if(url.pathname===ROOT+'/subscriptions'&&request.method==='DELETE'){
    const b=await bodyJson(request); if(b instanceof Response)return b;
    const endpoint=clean(b.endpoint,2048); if(!endpoint.startsWith('https://'))return fail('INVALID_PUSH_SUBSCRIPTION',422);
    try{
      await db.prepare('DELETE FROM push_subscriptions WHERE organization_id=? AND user_id=? AND endpoint=?')
        .bind(profile.organization_id,profile.id,endpoint).run();
      return json({ok:true});
    }catch{return fail('PUSH_SUBSCRIPTION_DELETE_FAILED',503);}
  }
  if(url.pathname===ROOT+'/test'&&request.method==='POST'){
    const v=vapid(env); if(!v)return fail('VAPID_NOT_CONFIGURED',503);
    try{
      const rows=await db.prepare('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE organization_id=? AND user_id=? AND is_active=1')
        .bind(profile.organization_id,profile.id).all<Row>();
      if(!rows.results.length)return fail('NO_ACTIVE_PUSH_DEVICE',409);
      let sent=0;
      for(const s of rows.results){
        try{
          const ok=await sender({endpoint:String(s.endpoint),keys:{p256dh:String(s.p256dh),auth:String(s.auth)}},
            rawPayload(JSON.stringify({title:'اعلان آزمایشی',body:'اعلان‌های سامانه گمرکی با موفقیت فعال شد.',tag:'test-push',url:'/reminders',data:{url:'/reminders'},dir:'rtl',lang:'fa'})),
            v,{ttl:86400,urgency:'high'});
          if(ok!==false){
            sent++;
            await db.prepare('UPDATE push_subscriptions SET last_seen_at=?,last_success_at=?,failure_count=0 WHERE id=? AND organization_id=? AND user_id=?')
              .bind(now(),now(),s.id,profile.organization_id,profile.id).run();
          }else{
            await db.prepare('DELETE FROM push_subscriptions WHERE id=? AND organization_id=? AND user_id=?').bind(s.id,profile.organization_id,profile.id).run();
          }
        }catch(e){
          if(e instanceof WebPushError&&(e.statusCode===404||e.statusCode===410)){
            await db.prepare('DELETE FROM push_subscriptions WHERE id=? AND organization_id=? AND user_id=?').bind(s.id,profile.organization_id,profile.id).run();
          }else{
            await db.prepare('UPDATE push_subscriptions SET failure_count=MIN(100,failure_count+1),last_seen_at=? WHERE id=? AND organization_id=? AND user_id=?')
              .bind(now(),s.id,profile.organization_id,profile.id).run();
          }
        }
      }
      return json({ok:sent>0,sent,attempted:rows.results.length},sent>0?200:502);
    }catch{return fail('PUSH_TEST_UNAVAILABLE',503);}
  }
  return fail('NOT_FOUND',404);
}

async function updateOutbox(db:PushD1Database,ids:string[],status:'queued'|'sent'|'failed'|'skipped',next:string|null,error:string|null,sentAt:string|null=null){
  if(!ids.length)return;
  const marks=ids.map(()=>'?').join(',');
  await db.prepare("UPDATE chat_notification_outbox SET status=?,next_attempt_at=?,last_error=?,sent_at=COALESCE(?,sent_at) WHERE id IN ("+marks+") AND status IN ('sending','queued')")
    .bind(status,next,error,sentAt,...ids).run();
}

function messagePayload(row:Row,hide:boolean,conversationId:string):Record<string,unknown>{
  const title=clean(row.title,180)||'پیام جدید';
  return {
    title:hide?'پیام جدید':title,
    body:hide?'پیام جدیدی برای شما ثبت شده است.':clean(row.body,240)||'پیام جدید',
    tag:'chat-'+conversationId,
    url:clean(row.url,500)||'/chat?conversation='+encodeURIComponent(conversationId),
    data:{conversationId,messageId:clean(row.message_id,128),senderName:hide?'':title},
    icon:'/pwa/icon-192.png',badge:'/pwa/monochrome-96.png',dir:'rtl',lang:'fa',
  };
}

export async function processChatPushOutbox(
  db:PushD1Database, env:PushWorkerEnv, cron:string, sender:Sender=sendPushNotification,
):Promise<{claimed:number;sent:number;retried:number;failed:number;skipped:number}>{
  const sum={claimed:0,sent:0,retried:0,failed:0,skipped:0};
  if(cron!=='* * * * *'||env.CHAT_PUSH_PORT_ENABLED!=='true'||env.CRON_SEND_CHAT_PUSH_ENABLED!=='true')return sum;
  const v=vapid(env); if(!v)throw new Error('VAPID_NOT_CONFIGURED');
  const at=now();
  const claimed=await db.prepare(
    "UPDATE chat_notification_outbox SET status='sending',attempts=attempts+1,next_attempt_at=? WHERE id IN ("+
    "SELECT id FROM chat_notification_outbox WHERE sent_at IS NULL AND status IN ('queued','sending') "+
    "AND COALESCE(next_attempt_at,scheduled_at,created_at)<=? AND attempts<8 "+
    "ORDER BY COALESCE(scheduled_at,created_at),created_at LIMIT 100"+
    ") RETURNING id,organization_id,user_id,conversation_id,message_id,title,body,url,payload,attempts"
  ).bind(new Date(Date.now()+300000).toISOString(),at).all<Row>();
  sum.claimed=claimed.results.length;
  const groups=new Map<string,Row[]>();
  for(const row of claimed.results){
    const key=String(row.user_id)+'|'+String(row.conversation_id);
    groups.set(key,[...(groups.get(key)||[]),row]);
  }
  for(const [key,rows] of groups){
    const [userId,conversationId]=key.split('|');
    const ids=rows.map(x=>String(x.id));
    const attempts=Math.max(...rows.map(x=>Number(x.attempts||0)));
    const org=String(rows[0].organization_id);
    const member=await db.prepare('SELECT muted_until FROM chat_v2_members WHERE organization_id=? AND conversation_id=? AND user_id=? AND left_at IS NULL AND deleted_at IS NULL LIMIT 1')
      .bind(org,conversationId,userId).first<{muted_until:string|null}>();
    if(!member){await updateOutbox(db,ids,'skipped',null,'not_active_conversation_member',at);sum.skipped+=ids.length;continue;}
    if(member.muted_until&&Date.parse(member.muted_until)>Date.now()){
      await updateOutbox(db,ids,'queued',member.muted_until,'conversation_muted');sum.retried+=ids.length;continue;
    }
    const pref=await db.prepare('SELECT hide_content FROM notification_preferences WHERE user_id=? LIMIT 1')
      .bind(userId).first<{hide_content:number|boolean}>();
    const subscriptions=await db.prepare('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE organization_id=? AND user_id=? AND is_active=1')
      .bind(org,userId).all<Row>();
    if(!subscriptions.results.length){
      await updateOutbox(db,ids,attempts>=8?'failed':'queued',attempts>=8?null:afterMinutes(15),'no_active_device');
      if(attempts>=8)sum.failed+=ids.length;else sum.retried+=ids.length;
      continue;
    }
    const latest=rows[rows.length-1];
    let stored:Row={};try{stored=JSON.parse(String(latest.payload||'{}')) as Row;}catch{stored={};}
    const hide=pref?.hide_content===true||Number(pref?.hide_content||0)===1;
    const payload={...messagePayload(latest,hide,conversationId),...(typeof stored.actions==='object'?{actions:stored.actions}:{})};
    let sentAny=false,transient=false;
    for(const sub of subscriptions.results){
      try{
        const ok=await sender({endpoint:String(sub.endpoint),keys:{p256dh:String(sub.p256dh),auth:String(sub.auth)}},rawPayload(JSON.stringify(payload)),v,{ttl:86400,urgency:'high'});
        if(ok!==false){
          sentAny=true;
          await db.prepare('UPDATE push_subscriptions SET last_seen_at=?,last_success_at=?,failure_count=0 WHERE id=? AND organization_id=? AND user_id=?')
            .bind(now(),now(),sub.id,org,userId).run();
        }else{
          await db.prepare('DELETE FROM push_subscriptions WHERE id=? AND organization_id=? AND user_id=?').bind(sub.id,org,userId).run();
        }
      }catch(e){
        if(e instanceof WebPushError&&(e.statusCode===404||e.statusCode===410)){
          await db.prepare('DELETE FROM push_subscriptions WHERE id=? AND organization_id=? AND user_id=?').bind(sub.id,org,userId).run();
        }else{
          transient=true;
          await db.prepare('UPDATE push_subscriptions SET failure_count=MIN(100,failure_count+1),last_seen_at=? WHERE id=? AND organization_id=? AND user_id=?')
            .bind(now(),sub.id,org,userId).run();
        }
      }
    }
    if(sentAny){await updateOutbox(db,ids,'sent',null,null,now());sum.sent+=ids.length;}
    else if(transient&&attempts>=8){await updateOutbox(db,ids,'failed',null,'push_delivery_attempts_exhausted');sum.failed+=ids.length;}
    else if(transient){await updateOutbox(db,ids,'queued',afterMinutes(attempts<=1?1:attempts<=3?5:15),'push_delivery_failed');sum.retried+=ids.length;}
    else if(attempts>=8){await updateOutbox(db,ids,'failed',null,'no_active_device');sum.failed+=ids.length;}
    else{await updateOutbox(db,ids,'queued',afterMinutes(15),'no_active_device');sum.retried+=ids.length;}
  }
  return sum;
}
