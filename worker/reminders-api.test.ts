import {describe,expect,it} from 'vitest';
import {handleRemindersApi,type RemindersD1Database,type RemindersD1Statement,type ReminderRecord} from './reminders-api';
class Statement implements RemindersD1Statement{
 values:unknown[]=[];
 constructor(readonly sql:string,private readonly db:FakeD1){}
 bind(...v:unknown[]){this.values=v;return this;}
 async first<T=Record<string,unknown>>(){return this.db.first<T>(this.sql,this.values);}
 async all<T=Record<string,unknown>>(){return this.db.all<T>(this.sql,this.values);}
 async run(){return {meta:{changes:this.db.run(this.sql,this.values)}};}
}
const seed=(id:string,org='org-a',extra:Partial<ReminderRecord>={}):ReminderRecord=>({
 id,organization_id:org,case_id:null,shipment_id:null,title:id,notes:null,due_at:null,priority:'normal',status:'open',kind:'other',
 entity_type:null,entity_id:null,created_by:'user-a',completed_at:null,completed_by:null,visibility:'private',all_day:0,timezone:'Asia/Tehran',
 client_uuid:null,deleted_at:null,created_at:'2026-11-29T10:00:00.000Z',updated_at:'2026-11-29T10:00:00.000Z',...extra,
});
class FakeD1 implements RemindersD1Database{
 reminders:ReminderRecord[]=[];auditRows:Record<string,unknown>[]=[];
 entities={shipments:[{id:'shipment-a',case_id:'case-a',organization_id:'org-a'}],cases:[{id:'case-a',organization_id:'org-a'}],
 clients:[{id:'client-a',organization_id:'org-a'}],customs_documents:[{id:'doc-a',case_id:'case-a',shipment_id:'shipment-a',organization_id:'org-a'}],
 shipment_documents:[{id:'shipdoc-a',shipment_id:'shipment-a',organization_id:'org-a'}]};
 prepare(sql:string){return new Statement(sql,this);}
 async batch(statements:RemindersD1Statement[]){let changes=0;for(const s of statements as Statement[])changes=this.run(s.sql,s.values,changes);return[];}
 private visible(org:string,actor:string){return this.reminders.filter(r=>r.organization_id===org&&!r.deleted_at&&(r.visibility==='team'||r.created_by===actor));}
 private filtered(sql:string,v:unknown[]){
  let rows=this.visible(String(v[0]),String(v[1])),i=2;
  if(sql.includes('status=?')){const st=String(v[i++]);rows=rows.filter(r=>r.status===st);}
  if(sql.includes('due_at>=?')){const d=String(v[i++]);rows=rows.filter(r=>Boolean(r.due_at)&&String(r.due_at)>=d);}
  if(sql.includes('due_at<?')){const d=String(v[i++]);rows=rows.filter(r=>Boolean(r.due_at)&&String(r.due_at)<d);}
  if(sql.includes('title LIKE ? OR notes LIKE ?')){const q=String(v[i++]).replace(/%/g,'');i++;rows=rows.filter(r=>r.title.includes(q)||String(r.notes||'').includes(q));}
  if(sql.includes('kind=?')){const k=String(v[i++]);rows=rows.filter(r=>r.kind===k);}
  if(sql.includes("status IN ('open','done')"))rows=rows.filter(r=>r.status==='open'||r.status==='done');
  return rows;
 }
 first<T>(sql:string,v:unknown[]):T|null{
  if(sql.includes('SUM(CASE WHEN status=')){
   const org=String(v[4]),actor=String(v[5]),start=String(v[0]),end=String(v[1]),now=String(v[2]),rows=this.visible(org,actor);
   return {total:rows.length,open_count:rows.filter(r=>r.status==='open').length,done_count:rows.filter(r=>r.status==='done').length,
    today_count:rows.filter(r=>r.status==='open'&&!!r.due_at&&r.due_at>=start&&r.due_at<end).length,
    overdue_count:rows.filter(r=>r.status==='open'&&!!r.due_at&&r.due_at<now).length,
    scheduled_count:rows.filter(r=>r.status==='open'&&!!r.due_at&&r.due_at>=now).length,
    undated_count:rows.filter(r=>r.status==='open'&&!r.due_at).length} as T;
  }
  if(sql.includes('SELECT id,deleted_at FROM operational_reminders')){
   const row=this.reminders.find(r=>r.id===String(v[0])&&r.organization_id===String(v[1]));
   return row?{id:row.id,deleted_at:row.deleted_at} as T:null;
  }
  if(sql.includes('FROM operational_reminders')&&sql.includes('COUNT(*) AS total'))return {total:this.filtered(sql,v).length} as T;
  if(sql.includes('FROM operational_reminders')&&sql.includes('client_uuid=?')){
   const row=this.reminders.find(r=>r.organization_id===String(v[0])&&r.client_uuid===String(v[1])&&r.created_by===String(v[2])&&!r.deleted_at);
   return row?{...row} as T:null;
  }
  if(sql.includes('FROM operational_reminders')&&sql.includes('id=? AND organization_id=?')){
   const row=this.reminders.find(r=>r.id===String(v[0])&&r.organization_id===String(v[1])&&!r.deleted_at&&(r.visibility==='team'||r.created_by===String(v[2])));
   return row?{...row} as T:null;
  }
  for(const name of ['shipments','cases','clients','customs_documents','shipment_documents'] as const){
   if(sql.includes('FROM '+name+' WHERE id=? AND organization_id=?')){
    const row=this.entities[name].find(r=>r.id===String(v[0])&&r.organization_id===String(v[1]));
    return row?{...row} as T:null;
   }
  }
  throw new Error('Unexpected query: '+sql);
 }
 all<T>(sql:string,v:unknown[]){const rows=this.filtered(sql,v),limit=Number(v[v.length-2]),offset=Number(v[v.length-1]);return{results:rows.slice(offset,offset+limit).map(r=>({...r}) as T)};}
 run(sql:string,v:unknown[],prev=0):number{
  if(sql.startsWith('INSERT INTO operational_reminders')){
   const r:ReminderRecord={id:String(v[0]),organization_id:String(v[1]),case_id:v[2] as string|null,shipment_id:v[3] as string|null,title:String(v[4]),notes:v[5] as string|null,
    due_at:v[6] as string|null,priority:String(v[7]) as ReminderRecord['priority'],status:String(v[8]) as ReminderRecord['status'],kind:String(v[9]) as ReminderRecord['kind'],
    entity_type:v[10] as string|null,entity_id:v[11] as string|null,created_by:String(v[12]),completed_at:v[13] as string|null,completed_by:v[14] as string|null,
    visibility:String(v[15]) as ReminderRecord['visibility'],all_day:Number(v[16]),timezone:String(v[17]),client_uuid:v[18] as string|null,deleted_at:v[19] as string|null,
    created_at:String(v[20]),updated_at:String(v[21])};
   if(r.client_uuid&&this.reminders.some(x=>x.organization_id===r.organization_id&&x.client_uuid===r.client_uuid))return 0;
   this.reminders.push(r);return 1;
  }
  if(sql.startsWith('UPDATE operational_reminders SET')){
   const setSql=sql.slice(sql.indexOf(' SET ')+5,sql.indexOf(' WHERE ')),fields=setSql.split(',').map(s=>s.trim().split('=')[0].trim());
   const id=String(v[fields.length]),org=String(v[fields.length+1]),actor=String(v[fields.length+2]);
   const row=this.reminders.find(r=>r.id===id&&r.organization_id===org&&!r.deleted_at&&(r.visibility==='team'||r.created_by===actor));
   if(!row)return 0;fields.forEach((f,i)=>{(row as unknown as Record<string,unknown>)[f]=v[i];});return 1;
  }
  if(sql.startsWith('INSERT INTO customs_os_audit_events')){
   if(prev>0)this.auditRows.push({id:v[0],organization_id:v[1],actor_user_id:v[2],action:v[3],entity_type:v[4],entity_id:v[5],before_json:v[6],after_json:v[7],request_id:v[8],created_at:v[9]});
   return prev>0?1:0;
  }
  throw new Error('Unexpected write: '+sql);
 }
}
const profile={id:'user-a',organization_id:'org-a',role:'owner',is_active:true};
const req=(method:string,path:string,body?:unknown,origin='https://stage.example')=>new Request('https://stage.example'+path,{
 method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),
});
describe('Cloudflare D1 operational reminders API',()=>{
 it('lists only visible rows belonging to the authenticated organization',async()=>{
  const db=new FakeD1();db.reminders=[seed('own'),seed('team','org-a',{visibility:'team',created_by:'u2'}),seed('private','org-a',{created_by:'u2'}),seed('foreign','org-b')];
  const url=new URL('https://stage.example/api/reminders?filter=all'),res=await handleRemindersApi(req('GET',url.pathname+url.search),db,url,profile);
  const body=await res.json() as {items:ReminderRecord[];total:number};expect(res.status).toBe(200);expect(body.items.map(x=>x.id).sort()).toEqual(['own','team']);expect(body.total).toBe(2);
 });
 it('creates a persisted linked record and an audit event',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/reminders');
  const res=await handleRemindersApi(req('POST','/api/reminders',{title:'پیگیری اسناد',entityType:'shipments',entityId:'shipment-a',clientUuid:'client-op-1'}),db,url,profile);
  const body=await res.json() as {reminder:ReminderRecord};expect(res.status).toBe(201);expect(body.reminder.shipment_id).toBe('shipment-a');
  expect(body.reminder.case_id).toBe('case-a');expect(db.reminders).toHaveLength(1);expect(db.auditRows[0].action).toBe('create');
 });
 it('replays idempotent requests only for the same creator and never leaks another user private reminder',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/reminders');
  db.reminders=[seed('existing','org-a',{title:'یادآور خصوصی موجود',client_uuid:'retry-key'})];
  const replay=await handleRemindersApi(req('POST','/api/reminders',{title:'عنوان دوباره',clientUuid:'retry-key'}),db,url,profile);
  const replayBody=await replay.json() as {reminder:ReminderRecord;replayed?:boolean};
  expect(replay.status).toBe(200);expect(replayBody.replayed).toBe(true);
  expect(replayBody.reminder.id).toBe('existing');expect(db.reminders).toHaveLength(1);

  db.reminders=[seed('private-other','org-a',{title:'اطلاعات محرمانه کاربر دیگر',created_by:'user-b',client_uuid:'collision-key'})];
  const collision=await handleRemindersApi(req('POST','/api/reminders',{title:'درخواست من',clientUuid:'collision-key'}),db,url,profile);
  const collisionBody=await collision.json() as {error?:string;reminder?:ReminderRecord};
  expect(collision.status).toBe(500);
  expect(collisionBody.reminder).toBeUndefined();
  expect(JSON.stringify(collisionBody)).not.toContain('اطلاعات محرمانه کاربر دیگر');
  expect(db.reminders).toHaveLength(1);
 });
 it('rejects cross-organization links and unsupported finance invoice link types',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/reminders');
  const missing=await handleRemindersApi(req('POST','/api/reminders',{title:'پیگیری',entityType:'shipments',entityId:'other'}),db,url,profile);
  expect(missing.status).toBe(404);expect(db.reminders).toHaveLength(0);
  const unsupported=await handleRemindersApi(req('POST','/api/reminders',{title:'مالی',entityType:'finance_invoices',entityId:'inv'}),db,url,profile);
  expect(unsupported.status).toBe(422);
 });
 it('completes and reopens reminder state through audited D1 updates',async()=>{
  const db=new FakeD1();db.reminders=[seed('r1')];const url=new URL('https://stage.example/api/reminders/r1');
  const res=await handleRemindersApi(req('PATCH','/api/reminders/r1',{status:'done'}),db,url,profile);
  const body=await res.json() as {reminder:ReminderRecord};expect(res.status).toBe(200);expect(body.reminder.status).toBe('done');
  expect(body.reminder.completed_by).toBe('user-a');expect(db.auditRows[0].action).toBe('update');
 });
 it('soft-deletes without removing the row and records the delete audit',async()=>{
  const db=new FakeD1();db.reminders=[seed('r1')];const url=new URL('https://stage.example/api/reminders/r1');
  const res=await handleRemindersApi(req('DELETE','/api/reminders/r1'),db,url,profile);
  expect(res.status).toBe(204);expect(db.reminders).toHaveLength(1);expect(db.reminders[0].status).toBe('dismissed');
  expect(db.reminders[0].deleted_at).toBeTruthy();expect(db.auditRows[0].action).toBe('delete');
 });
 it('rejects inactive client role and cross-origin access',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/reminders');
  const forbidden=await handleRemindersApi(req('GET','/api/reminders'),db,url,{...profile,role:'client'});expect(forbidden.status).toBe(403);
  const cross=await handleRemindersApi(req('POST','/api/reminders',{title:'X'},'https://attacker.example'),db,url,profile);expect(cross.status).toBe(403);
 });
 it('calculates tenant-scoped summary counts over requested date window',async()=>{
  const db=new FakeD1();
  const now=new Date(),startDate=new Date(now);startDate.setUTCHours(0,0,0,0);
  const endDate=new Date(startDate);endDate.setUTCDate(endDate.getUTCDate()+1);
  const todayDue=new Date(now.getTime()+60*60*1000).toISOString();
  const yesterdayDue=new Date(now.getTime()-24*60*60*1000).toISOString();
  db.reminders=[seed('today','org-a',{due_at:todayDue}),seed('done','org-a',{status:'done'}),
    seed('team-old','org-a',{visibility:'team',created_by:'u2',due_at:yesterdayDue}),seed('foreign','org-b')];
  const start=startDate.toISOString(),end=endDate.toISOString(),path='/api/reminders/summary?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end);
  const url=new URL('https://stage.example'+path),res=await handleRemindersApi(req('GET',path),db,url,profile);
  const body=await res.json() as {summary:{total:number;open:number;done:number;today:number;overdue:number}};
  expect(res.status).toBe(200);expect(body.summary.total).toBe(3);expect(body.summary.open).toBe(2);expect(body.summary.done).toBe(1);
  expect(body.summary.today).toBe(1);expect(body.summary.overdue).toBe(1);
 });
});
