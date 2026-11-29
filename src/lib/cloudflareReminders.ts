export interface CloudflareReminderRecord {
  id:string; organization_id:string; case_id:string|null; shipment_id:string|null; title:string; notes:string|null;
  due_at:string|null; priority:'low'|'normal'|'high'|'urgent'; status:'open'|'done'|'dismissed';
  kind:'document'|'shipment'|'finance'|'other'; entity_type:string|null; entity_id:string|null; created_by:string;
  completed_at:string|null; completed_by:string|null; visibility:'private'|'team'; all_day:number;
  timezone:string; client_uuid:string|null; deleted_at:string|null; created_at:string; updated_at:string;
}
export interface CloudflareReminderInput {
  title:string; notes?:string|null; dueAt?:string|null; priority?:CloudflareReminderRecord['priority'];
  kind?:CloudflareReminderRecord['kind']; visibility?:CloudflareReminderRecord['visibility'];
  allDay?:boolean; entityType?:string|null; entityId?:string|null; clientUuid?:string|null;
}
export interface CloudflareReminderSummary { total:number; open:number; done:number; today:number; overdue:number; scheduled:number; undated:number; }
export class CloudflareRemindersApiError extends Error {
  readonly code:string; readonly status:number;
  constructor(code:string,status:number){
    const messages:Record<string,string>={
      UNAUTHORIZED:'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
      FORBIDDEN:'دسترسی لازم برای مدیریت یادآورها وجود ندارد.',
      INVALID_TITLE:'عنوان یادآور را وارد کنید.',
      INVALID_DUE_AT:'تاریخ یادآور معتبر نیست.',
      LINKED_ENTITY_NOT_FOUND:'محموله، پرونده یا سند پیوندشده پیدا نشد یا متعلق به این سازمان نیست.',
      ENTITY_TYPE_UNSUPPORTED:'پیوند این نوع اطلاعات هنوز در API کلادفلر پیاده‌سازی نشده است.',
      ENTITY_LINK_INCOMPLETE:'برای پیوند باید نوع و شناسه رکورد با هم ارسال شوند.',
      REMINDER_NOT_FOUND:'یادآور پیدا نشد یا دسترسی نمایش آن وجود ندارد.',
      ORIGIN_FORBIDDEN:'درخواست از مبدأ غیرمجاز ارسال شده است.',
      REMINDERS_LIST_UNAVAILABLE:'دریافت یادآورها از پایگاه داده انجام نشد.',
      REMINDER_CREATE_FAILED:'ذخیره یادآور در پایگاه داده انجام نشد.',
      REMINDER_CREATE_NOT_CONFIRMED:'ذخیره یادآور توسط پایگاه داده تأیید نشد.',
      REMINDER_UPDATE_FAILED:'ویرایش یادآور در پایگاه داده انجام نشد.',
      REMINDER_UPDATE_NOT_CONFIRMED:'ویرایش یادآور توسط پایگاه داده تأیید نشد.',
      REMINDER_DELETE_NOT_CONFIRMED:'حذف یادآور توسط پایگاه داده تأیید نشد.',
      INVALID_DATE_RANGE:'بازه تاریخ یادآورها معتبر نیست.',
      REQUEST_TOO_LARGE:'حجم اطلاعات ارسالی بیش از حد مجاز است.',
    };
    super(messages[code]||'عملیات یادآور انجام نشد. اتصال و دسترسی را بررسی کنید.');
    this.name='CloudflareRemindersApiError';this.code=code;this.status=status;
  }
}
async function request<T>(path:string,init:RequestInit={}):Promise<T>{
  let response:Response;
  try{response=await fetch(path,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers,
  }});}catch{throw new CloudflareRemindersApiError('NETWORK_ERROR',0);}
  if(response.status===204)return undefined as T;
  let payload:Record<string,unknown>;
  try{payload=await response.json() as Record<string,unknown>;}catch{throw new CloudflareRemindersApiError('INVALID_API_RESPONSE',response.status);}
  if(!response.ok)throw new CloudflareRemindersApiError(typeof payload.error==='string'?payload.error:'REQUEST_FAILED',response.status);
  return payload as T;
}
export const cloudflareRemindersApi={
  list:(options:{filter?:'open'|'done'|'all'|'today'|'scheduled'|'overdue'|'undated';search?:string;kind?:CloudflareReminderRecord['kind'];limit?:number;offset?:number;start?:string;end?:string}={})=>{
    const params=new URLSearchParams();params.set('filter',options.filter||'open');
    params.set('limit',String(Math.min(100,Math.max(1,options.limit??50))));
    params.set('offset',String(Math.max(0,options.offset??0)));
    if(options.search?.trim())params.set('search',options.search.trim());
    if(options.kind)params.set('kind',options.kind);if(options.start)params.set('start',options.start);if(options.end)params.set('end',options.end);
    return request<{ok:true;items:CloudflareReminderRecord[];total:number;limit:number;offset:number}>('/api/reminders?'+params.toString());
  },
  summary:(range:{start:string;end:string})=>request<{ok:true;summary:CloudflareReminderSummary}>('/api/reminders/summary?'+new URLSearchParams(range).toString()),
  get:(id:string)=>request<{ok:true;reminder:CloudflareReminderRecord}>('/api/reminders/'+encodeURIComponent(id)),
  create:(input:CloudflareReminderInput)=>request<{ok:true;reminder:CloudflareReminderRecord;replayed?:boolean}>('/api/reminders',{method:'POST',body:JSON.stringify(input)}),
  update:(id:string,patch:Partial<Pick<CloudflareReminderInput,'title'|'notes'|'dueAt'|'priority'|'visibility'|'allDay'>>&{status?:'open'|'done'})=>
    request<{ok:true;reminder:CloudflareReminderRecord}>('/api/reminders/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(patch)}),
  remove:(id:string)=>request<void>('/api/reminders/'+encodeURIComponent(id),{method:'DELETE'}),
};
