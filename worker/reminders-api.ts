export interface RemindersD1Statement {
  bind(...values: unknown[]): RemindersD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface RemindersD1Database {
  prepare(sql: string): RemindersD1Statement;
  batch(statements: RemindersD1Statement[]): Promise<unknown[]>;
}
export interface RemindersApiProfile { id: string; organization_id: string; role: string; is_active: boolean; }
export interface ReminderRecord {
  id: string; organization_id: string; case_id: string | null; shipment_id: string | null;
  title: string; notes: string | null; due_at: string | null;
  priority: 'low' | 'normal' | 'high' | 'urgent'; status: 'open' | 'done' | 'dismissed';
  kind: 'document' | 'shipment' | 'finance' | 'other'; entity_type: string | null; entity_id: string | null;
  created_by: string; completed_at: string | null; completed_by: string | null;
  visibility: 'private' | 'team'; all_day: number; timezone: string; client_uuid: string | null;
  deleted_at: string | null; created_at: string; updated_at: string;
}
type Kind = ReminderRecord['kind'];
type Priority = ReminderRecord['priority'];
type Visibility = ReminderRecord['visibility'];
type Input = {
  title: string; notes: string | null; dueAt: string | null; priority: Priority; kind: Kind;
  visibility: Visibility; allDay: boolean; entityType: string | null; entityId: string | null; clientUuid: string | null;
};
const COLLECTION = '/api/reminders';
const COLUMNS = 'id,organization_id,case_id,shipment_id,title,notes,due_at,priority,status,kind,entity_type,entity_id,created_by,completed_at,completed_by,visibility,all_day,timezone,client_uuid,deleted_at,created_at,updated_at';
const ROLES = new Set(['owner','admin','broker','accountant','warehouse']);
const KINDS = new Set<Kind>(['document','shipment','finance','other']);
const PRIORITIES = new Set<Priority>(['low','normal','high','urgent']);
const VISIBILITIES = new Set<Visibility>(['private','team']);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: {
  'content-type':'application/json; charset=utf-8','cache-control':'no-store, private',
  'x-content-type-options':'nosniff','referrer-policy':'same-origin',
}});
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => json({ok:false,error,...extra},status);
const sameOrigin = (request: Request, url: URL) => {
  const origin = request.headers.get('origin');
  return (!origin || origin === url.origin) && request.headers.get('sec-fetch-site') !== 'cross-site';
};
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (v: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(v,k);
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const value = v.trim();
  return value ? value.slice(0,max) : null;
};
const dateValue = (v: unknown): string | null | undefined => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return undefined;
  return new Date(v).toISOString();
};
const readBody = async (request: Request): Promise<Record<string, unknown> | Response> => {
  if (Number(request.headers.get('content-length') || 0) > 16384) return fail('REQUEST_TOO_LARGE',413);
  let raw: string;
  try { raw = await request.text(); } catch { return fail('INVALID_JSON',400); }
  if (new TextEncoder().encode(raw).byteLength > 16384) return fail('REQUEST_TOO_LARGE',413);
  try { const parsed: unknown = JSON.parse(raw); return object(parsed) ? parsed : fail('INVALID_REQUEST',400); }
  catch { return fail('INVALID_JSON',400); }
};
const parseInput = (body: Record<string, unknown>): Input | Response => {
  const title = text(body.title,240);
  if (!title) return fail('INVALID_TITLE',422);
  if (body.notes !== undefined && body.notes !== null && typeof body.notes !== 'string') return fail('INVALID_NOTES',422);
  const dueAt = dateValue(body.dueAt);
  if (dueAt === undefined) return fail('INVALID_DUE_AT',422);
  const priority = body.priority === undefined ? 'normal' : body.priority;
  const kind = body.kind === undefined ? 'other' : body.kind;
  const visibility = body.visibility === undefined ? 'private' : body.visibility;
  if (typeof priority !== 'string' || !PRIORITIES.has(priority as Priority)) return fail('INVALID_PRIORITY',422);
  if (typeof kind !== 'string' || !KINDS.has(kind as Kind)) return fail('INVALID_KIND',422);
  if (typeof visibility !== 'string' || !VISIBILITIES.has(visibility as Visibility)) return fail('INVALID_VISIBILITY',422);
  const allDay = body.allDay === undefined ? false : body.allDay;
  if (typeof allDay !== 'boolean') return fail('INVALID_ALL_DAY',422);
  const entityType = body.entityType == null || body.entityType === '' ? null : text(body.entityType,64);
  const entityId = body.entityId == null || body.entityId === '' ? null : text(body.entityId,128);
  if ((body.entityType && !entityType) || (body.entityId && !entityId)) return fail('INVALID_ENTITY_LINK',422);
  if (Boolean(entityType) !== Boolean(entityId)) return fail('ENTITY_LINK_INCOMPLETE',422);
  const clientUuid = body.clientUuid == null || body.clientUuid === '' ? null : text(body.clientUuid,128);
  if (body.clientUuid && !clientUuid) return fail('INVALID_CLIENT_UUID',422);
  return { title, notes: text(body.notes,5000), dueAt, priority:priority as Priority, kind:kind as Kind,
    visibility:visibility as Visibility, allDay, entityType, entityId, clientUuid };
};
const getVisible = (db: RemindersD1Database, id: string, org: string, actor: string) =>
  db.prepare('SELECT '+COLUMNS+' FROM operational_reminders WHERE id=? AND organization_id=? AND deleted_at IS NULL AND (visibility=\'team\' OR created_by=?) LIMIT 1')
    .bind(id,org,actor).first<ReminderRecord>();
const getByUuid = (db: RemindersD1Database, org: string, uuid: string, actor: string) =>
  db.prepare('SELECT '+COLUMNS+' FROM operational_reminders WHERE organization_id=? AND client_uuid=? AND created_by=? AND deleted_at IS NULL LIMIT 1')
    .bind(org,uuid,actor).first<ReminderRecord>();

type Link = { entityType:string; entityId:string; caseId:string|null; shipmentId:string|null };
const resolveLink = async (db: RemindersD1Database, org: string, type: string | null, id: string | null): Promise<Link|null|Response> => {
  if (!type || !id) return null;
  if (type === 'shipments') {
    const row = await db.prepare('SELECT id,case_id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(id,org).first<{id:string;case_id:string|null}>();
    return row ? {entityType:type,entityId:row.id,caseId:row.case_id,shipmentId:row.id} : fail('LINKED_ENTITY_NOT_FOUND',404);
  }
  if (type === 'cases') {
    const row = await db.prepare('SELECT id FROM cases WHERE id=? AND organization_id=? LIMIT 1').bind(id,org).first<{id:string}>();
    return row ? {entityType:type,entityId:row.id,caseId:row.id,shipmentId:null} : fail('LINKED_ENTITY_NOT_FOUND',404);
  }
  if (type === 'clients') {
    const row = await db.prepare('SELECT id FROM clients WHERE id=? AND organization_id=? LIMIT 1').bind(id,org).first<{id:string}>();
    return row ? {entityType:type,entityId:row.id,caseId:null,shipmentId:null} : fail('LINKED_ENTITY_NOT_FOUND',404);
  }
  if (type === 'customs_documents' || type === 'documents') {
    const row = await db.prepare('SELECT id,case_id,shipment_id FROM customs_documents WHERE id=? AND organization_id=? LIMIT 1')
      .bind(id,org).first<{id:string;case_id:string|null;shipment_id:string|null}>();
    return row ? {entityType:'customs_documents',entityId:row.id,caseId:row.case_id,shipmentId:row.shipment_id} : fail('LINKED_ENTITY_NOT_FOUND',404);
  }
  if (type === 'shipment_documents') {
    const row = await db.prepare('SELECT id,shipment_id FROM shipment_documents WHERE id=? AND organization_id=? LIMIT 1')
      .bind(id,org).first<{id:string;shipment_id:string|null}>();
    if (!row) return fail('LINKED_ENTITY_NOT_FOUND',404);
    if (!row.shipment_id) return {entityType:type,entityId:row.id,caseId:null,shipmentId:null};
    const shipment = await db.prepare('SELECT id,case_id FROM shipments WHERE id=? AND organization_id=? LIMIT 1')
      .bind(row.shipment_id,org).first<{id:string;case_id:string|null}>();
    return shipment ? {entityType:type,entityId:row.id,caseId:shipment.case_id,shipmentId:shipment.id} : fail('LINKED_ENTITY_NOT_FOUND',404);
  }
  return fail('ENTITY_TYPE_UNSUPPORTED',422,{supported:['shipments','cases','clients','customs_documents','shipment_documents']});
};
const audit = (db: RemindersD1Database, request: Request, profile: RemindersApiProfile,
  action:'create'|'update'|'delete', id:string, before:ReminderRecord|null, after:ReminderRecord|null, now:string) =>
  db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()>0')
    .bind(crypto.randomUUID(),profile.organization_id,profile.id,action,'operational_reminder',id,
      before?JSON.stringify(before):null,after?JSON.stringify(after):null,request.headers.get('cf-ray')||crypto.randomUUID(),now);
const readId = (path:string):string|null|Response => {
  if (path === COLLECTION || path === COLLECTION+'/') return null;
  if (!path.startsWith(COLLECTION+'/')) return fail('NOT_FOUND',404);
  const raw=path.slice(COLLECTION.length+1);
  if (!raw || raw.includes('/')) return fail('INVALID_REMINDER_ID',400);
  try { const id=decodeURIComponent(raw); return id && id.length<=128 && !id.includes('/') ? id : fail('INVALID_REMINDER_ID',400); }
  catch { return fail('INVALID_REMINDER_ID',400); }
};
const bounded = (raw:string|null, fallback:number, max:number) => {
  const n=Number(raw);
  return raw && Number.isSafeInteger(n) && n>=0 && n<=max ? n : fallback;
};
const queryDate = (raw:string|null):string|null|undefined => {
  if (!raw) return null;
  const d=Date.parse(raw);
  return Number.isFinite(d) ? new Date(d).toISOString() : undefined;
};
const listWhere = (url:URL, profile:RemindersApiProfile):{sql:string;values:unknown[]}|Response => {
  const parts=['organization_id=?','deleted_at IS NULL',"(visibility='team' OR created_by=?)"];
  const values:unknown[]=[profile.organization_id,profile.id];
  const filter=url.searchParams.get('filter')||'open';
  const now=new Date().toISOString();
  if (filter==='open'||filter==='done') { parts.push('status=?'); values.push(filter); }
  else if (filter==='all') parts.push("status IN ('open','done')");
  else if (filter==='today') {
    const start=queryDate(url.searchParams.get('start')),end=queryDate(url.searchParams.get('end'));
    if (!start||!end||start===undefined||end===undefined||end<=start) return fail('INVALID_DATE_RANGE',400);
    parts.push("status='open' AND due_at>=? AND due_at<?"); values.push(start,end);
  } else if (filter==='scheduled') { parts.push("status='open' AND due_at>=?"); values.push(now); }
  else if (filter==='overdue') { parts.push("status='open' AND due_at<?"); values.push(now); }
  else if (filter==='undated') parts.push("status='open' AND due_at IS NULL");
  else return fail('INVALID_FILTER',400);
  const search=(url.searchParams.get('search')||'').trim().slice(0,100);
  if (search) { parts.push('(title LIKE ? OR notes LIKE ?)'); values.push('%'+search+'%','%'+search+'%'); }
  const kind=url.searchParams.get('kind');
  if (kind) { if (!KINDS.has(kind as Kind)) return fail('INVALID_KIND',400); parts.push('kind=?'); values.push(kind); }
  return {sql:parts.join(' AND '),values};
};
const patch = async (request:Request,db:RemindersD1Database,id:string,profile:RemindersApiProfile):Promise<Response> => {
  const body=await readBody(request); if (body instanceof Response) return body;
  const allowed=new Set(['title','notes','dueAt','priority','status','allDay','visibility']);
  if (Object.keys(body).some(k=>!allowed.has(k))) return fail('PATCH_FIELD_NOT_ALLOWED',422);
  const before=await getVisible(db,id,profile.organization_id,profile.id); if (!before) return fail('REMINDER_NOT_FOUND',404);
  const sets:string[]=[]; const values:unknown[]=[]; const after:ReminderRecord={...before};
  if (has(body,'title')) { const v=text(body.title,240); if(!v)return fail('INVALID_TITLE',422); sets.push('title=?');values.push(v);after.title=v; }
  if (has(body,'notes')) { if(body.notes!==null&&typeof body.notes!=='string')return fail('INVALID_NOTES',422);const v=text(body.notes,5000);sets.push('notes=?');values.push(v);after.notes=v; }
  if (has(body,'dueAt')) { const v=dateValue(body.dueAt);if(v===undefined)return fail('INVALID_DUE_AT',422);sets.push('due_at=?');values.push(v);after.due_at=v; }
  if (has(body,'priority')) { if(typeof body.priority!=='string'||!PRIORITIES.has(body.priority as Priority))return fail('INVALID_PRIORITY',422);sets.push('priority=?');values.push(body.priority);after.priority=body.priority as Priority; }
  if (has(body,'status')) {
    if(body.status!=='open'&&body.status!=='done')return fail('INVALID_STATUS',422);
    const completedAt=body.status==='done'?new Date().toISOString():null;
    sets.push('status=?','completed_at=?','completed_by=?');values.push(body.status,completedAt,body.status==='done'?profile.id:null);
    after.status=body.status;after.completed_at=completedAt;after.completed_by=body.status==='done'?profile.id:null;
  }
  if (has(body,'allDay')) { if(typeof body.allDay!=='boolean')return fail('INVALID_ALL_DAY',422);sets.push('all_day=?');values.push(body.allDay?1:0);after.all_day=body.allDay?1:0; }
  if (has(body,'visibility')) { if(typeof body.visibility!=='string'||!VISIBILITIES.has(body.visibility as Visibility))return fail('INVALID_VISIBILITY',422);sets.push('visibility=?');values.push(body.visibility);after.visibility=body.visibility as Visibility; }
  if(!sets.length)return fail('EMPTY_UPDATE',422);
  const now=new Date().toISOString();after.updated_at=now;values.push(now,id,profile.organization_id,profile.id);
  await db.batch([
    db.prepare('UPDATE operational_reminders SET '+sets.join(',')+',updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL AND (visibility=\'team\' OR created_by=?)').bind(...values),
    audit(db,request,profile,'update',id,before,after,now),
  ]);
  const saved=await getVisible(db,id,profile.organization_id,profile.id);
  return saved?json({ok:true,reminder:saved}):fail('REMINDER_UPDATE_NOT_CONFIRMED',500);
};
const softDelete = async (request:Request,db:RemindersD1Database,id:string,profile:RemindersApiProfile):Promise<Response> => {
  const before=await getVisible(db,id,profile.organization_id,profile.id);if(!before)return fail('REMINDER_NOT_FOUND',404);
  const now=new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE operational_reminders SET status=?,deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL AND (visibility=\'team\' OR created_by=?)')
      .bind('dismissed',now,now,id,profile.organization_id,profile.id),
    audit(db,request,profile,'delete',id,before,null,now),
  ]);
  const row=await db.prepare('SELECT id,deleted_at FROM operational_reminders WHERE id=? AND organization_id=? LIMIT 1')
    .bind(id,profile.organization_id).first<{id:string;deleted_at:string|null}>();
  return row?.deleted_at ? new Response(null,{status:204,headers:{'cache-control':'no-store, private'}}) : fail('REMINDER_DELETE_NOT_CONFIRMED',500);
};

export const handleRemindersApi = async (request:Request,db:RemindersD1Database,url:URL,profile:RemindersApiProfile):Promise<Response> => {
  if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
  if(!profile.is_active||!profile.id||!profile.organization_id||!ROLES.has(profile.role))return fail('FORBIDDEN',403);

  if(url.pathname===COLLECTION+'/summary'){
    if(request.method!=='GET')return fail('METHOD_NOT_ALLOWED',405,{allow:['GET']});
    const start=queryDate(url.searchParams.get('start')),end=queryDate(url.searchParams.get('end'));
    if(!start||!end||start===undefined||end===undefined||end<=start)return fail('INVALID_DATE_RANGE',400);
    const now=new Date().toISOString();
    try{
      const row=await db.prepare(
        'SELECT COUNT(*) AS total,'+
        "SUM(CASE WHEN status='open' THEN 1 ELSE 0 END) AS open_count,"+
        "SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done_count,"+
        "SUM(CASE WHEN status='open' AND due_at>=? AND due_at<? THEN 1 ELSE 0 END) AS today_count,"+
        "SUM(CASE WHEN status='open' AND due_at<? THEN 1 ELSE 0 END) AS overdue_count,"+
        "SUM(CASE WHEN status='open' AND due_at>=? THEN 1 ELSE 0 END) AS scheduled_count,"+
        "SUM(CASE WHEN status='open' AND due_at IS NULL THEN 1 ELSE 0 END) AS undated_count "+
        'FROM operational_reminders WHERE organization_id=? AND deleted_at IS NULL AND (visibility=\'team\' OR created_by=?)'
      ).bind(start,end,now,now,profile.organization_id,profile.id).first<Record<string,number>>();
      return json({ok:true,summary:{
        total:Number(row?.total||0),open:Number(row?.open_count||0),done:Number(row?.done_count||0),
        today:Number(row?.today_count||0),overdue:Number(row?.overdue_count||0),
        scheduled:Number(row?.scheduled_count||0),undated:Number(row?.undated_count||0),
      }});
    }catch{return fail('REMINDERS_SUMMARY_UNAVAILABLE',503);}
  }

  if(url.pathname===COLLECTION||url.pathname===COLLECTION+'/'){
    if(request.method==='GET'){
      const where=listWhere(url,profile);if(where instanceof Response)return where;
      const limit=bounded(url.searchParams.get('limit'),30,100),offset=bounded(url.searchParams.get('offset'),0,1000000);
      try{
        const [count,rows]=await Promise.all([
          db.prepare('SELECT COUNT(*) AS total FROM operational_reminders WHERE '+where.sql).bind(...where.values).first<{total:number}>(),
          db.prepare('SELECT '+COLUMNS+' FROM operational_reminders WHERE '+where.sql+' ORDER BY CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,due_at ASC,created_at DESC LIMIT ? OFFSET ?')
            .bind(...where.values,limit,offset).all<ReminderRecord>(),
        ]);
        return json({ok:true,items:rows.results,total:Number(count?.total||0),limit,offset});
      }catch{return fail('REMINDERS_LIST_UNAVAILABLE',503);}
    }

    if(request.method==='POST'){
      const body=await readBody(request);if(body instanceof Response)return body;
      const input=parseInput(body);if(input instanceof Response)return input;
      if(input.clientUuid){
        try{const existing=await getByUuid(db,profile.organization_id,input.clientUuid,profile.id);if(existing)return json({ok:true,reminder:existing,replayed:true});}
        catch{return fail('REMINDERS_IDEMPOTENCY_CHECK_FAILED',503);}
      }
      let link:Link|null;
      try{const resolved=await resolveLink(db,profile.organization_id,input.entityType,input.entityId);if(resolved instanceof Response)return resolved;link=resolved;}
      catch{return fail('LINKED_ENTITY_LOOKUP_FAILED',503);}
      const now=new Date().toISOString(),id=crypto.randomUUID();
      const record:ReminderRecord={
        id,organization_id:profile.organization_id,case_id:link?.caseId??null,shipment_id:link?.shipmentId??null,
        title:input.title,notes:input.notes,due_at:input.dueAt,priority:input.priority,status:'open',kind:input.kind,
        entity_type:link?.entityType??null,entity_id:link?.entityId??null,created_by:profile.id,
        completed_at:null,completed_by:null,visibility:input.visibility,all_day:input.allDay?1:0,
        timezone:'Asia/Tehran',client_uuid:input.clientUuid,deleted_at:null,created_at:now,updated_at:now,
      };
      try{
        await db.batch([
          db.prepare('INSERT INTO operational_reminders ('+COLUMNS+') VALUES ('+Array.from({length:22},()=>'?').join(',')+')')
            .bind(record.id,record.organization_id,record.case_id,record.shipment_id,record.title,record.notes,record.due_at,
              record.priority,record.status,record.kind,record.entity_type,record.entity_id,record.created_by,
              record.completed_at,record.completed_by,record.visibility,record.all_day,record.timezone,record.client_uuid,
              record.deleted_at,record.created_at,record.updated_at),
          audit(db,request,profile,'create',id,null,record,now),
        ]);
        const saved=await getVisible(db,id,profile.organization_id,profile.id);
        if(saved)return json({ok:true,reminder:saved},201);
        if(input.clientUuid){const existing=await getByUuid(db,profile.organization_id,input.clientUuid,profile.id);if(existing)return json({ok:true,reminder:existing,replayed:true});}
        return fail('REMINDER_CREATE_NOT_CONFIRMED',500);
      }catch{
        if(input.clientUuid){try{const existing=await getByUuid(db,profile.organization_id,input.clientUuid,profile.id);if(existing)return json({ok:true,reminder:existing,replayed:true});}catch{}}
        return fail('REMINDER_CREATE_FAILED',500);
      }
    }
    return fail('METHOD_NOT_ALLOWED',405,{allow:['GET','POST']});
  }

  const id=readId(url.pathname);if(id instanceof Response)return id;if(!id)return fail('INVALID_REMINDER_ID',400);
  if(request.method==='GET'){
    try{const row=await getVisible(db,id,profile.organization_id,profile.id);return row?json({ok:true,reminder:row}):fail('REMINDER_NOT_FOUND',404);}
    catch{return fail('REMINDER_READ_FAILED',503);}
  }
  if(request.method==='PATCH'){
    try{return await patch(request,db,id,profile);}catch{return fail('REMINDER_UPDATE_FAILED',500);}
  }
  if(request.method==='DELETE'){
    try{return await softDelete(request,db,id,profile);}catch{return fail('REMINDER_DELETE_FAILED',500);}
  }
  return fail('METHOD_NOT_ALLOWED',405,{allow:['GET','PATCH','DELETE']});
};
