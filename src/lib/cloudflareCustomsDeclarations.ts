export interface CloudflareCustomsDeclaration {
  id:string;organization_id:string;case_id:string|null;shipment_id:string|null;
  kottaj_number:string;declaration_date:string;customs_path:'green'|'yellow'|'red';
  payment_reference:string|null;total_duties_irr:number|null;customs_office_id:string|null;
  customs_regime:string|null;workflow_stage:number|null;declaration_file_name:string|null;
  declaration_file_path:string|null;declaration_file_manager_file_id:string|null;
  shipment_name?:string|null;shipment_client_id?:string|null;bill_of_lading_no?:string|null;
  vessel_type?:string|null;tariff_code?:string|null;cargo_description?:string|null;
  created_at:string;updated_at:string;
}
export interface CloudflareCustomsDeclarationInput {
  shipmentId:string;kottajNumber:string;declarationDate:string;customsPath:'green'|'yellow'|'red';
  paymentReference?:string|null;totalDutiesIrr:number|null;declarationFileManagerFileId?:string|null;
}
export class CloudflareCustomsDeclarationsError extends Error {
  readonly code:string;
  readonly status:number;
  readonly existingDeclarationId?:string;
  constructor(code:string,status:number,existingDeclarationId?:string){
    const labels:Record<string,string>={
      UNAUTHORIZED:'نشست ورود معتبر نیست؛ دوباره وارد شوید.',
      FORBIDDEN:'مجوز ثبت یا مشاهده اظهارنامه را ندارید.',
      SHIPMENT_NOT_FOUND:'محموله در سازمان شما پیدا نشد.',
      PRE_DECLARATION_REQUIRED:'ابتدا گمرک و رویه گمرکی را در مرحله پیش‌اظهار ذخیره کنید.',
      CUSTOMS_REGIME_REQUIRED:'رویه گمرکی برای این محموله ثبت نشده است.',
      KOTTAJ_NUMBER_REQUIRED:'شماره کوتاژ الزامی است.',
      DECLARATION_DATE_REQUIRED:'تاریخ اظهارنامه را وارد کنید.',
      INVALID_DECLARATION_DATE:'تاریخ اظهارنامه معتبر نیست.',
      INVALID_CUSTOMS_PATH:'مسیر اظهارنامه را از سبز، زرد یا قرمز انتخاب کنید.',
      INVALID_TOTAL_DUTIES:'مبلغ حقوق ورودی باید عدد صحیح نامنفی باشد.',
      KOTTAJ_NUMBER_ALREADY_EXISTS:'این شماره کوتاژ در سازمان قبلاً ثبت شده است.',
      DECLARATION_ALREADY_EXISTS:'برای این محموله اظهارنامه‌ای ثبت شده است.',
      DECLARATION_FILE_NOT_FOUND:'سند انتخاب‌شده در فایل‌منیجر پیدا نشد.',
      DECLARATION_FILE_ARCHIVED:'سند انتخاب‌شده بایگانی شده و قابل اتصال نیست.',
      DECLARATION_FILE_SCOPE_MISMATCH:'سند انتخابی متعلق به این محموله یا صاحب کالا نیست.',
      DECLARATION_FILE_BINARY_MISSING:'نسخه باینری سند در آرشیو پیدا نشد؛ اتصال متوقف شد.',
      DECLARATION_FILE_BINARY_NOT_CONFIRMED:'رسید فایل تلگرام کامل و تأییدشده نیست؛ این سند به اظهارنامه متصل نشد.',
      DECLARATION_WRITE_NOT_CONFIRMED:'ثبت اظهارنامه توسط D1 تأیید نشد.',
      CUSTOMS_DECLARATION_CREATE_FAILED:'ثبت اظهارنامه در Cloudflare D1 انجام نشد.',
      CUSTOMS_DECLARATION_UPDATE_FAILED:'ویرایش اظهارنامه در Cloudflare D1 انجام نشد.',
      NETWORK_ERROR:'ارتباط با Worker برقرار نشد.',
    };
    super(labels[code]||'عملیات اظهارنامه انجام نشد. اطلاعات فرم را بررسی کنید.');
    this.name='CloudflareCustomsDeclarationsError';this.code=code;this.status=status;
    this.existingDeclarationId=existingDeclarationId;
  }
}
async function request<T>(path:string,init:RequestInit={}):Promise<T>{
  let response:Response;
  try{
    response=await fetch(path,{...init,credentials:'same-origin',cache:'no-store',
      headers:{Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers}});
  }catch{throw new CloudflareCustomsDeclarationsError('NETWORK_ERROR',0);}
  let payload:Record<string,unknown>;
  try{payload=await response.json() as Record<string,unknown>;}
  catch{throw new CloudflareCustomsDeclarationsError('INVALID_API_RESPONSE',response.status);}
  if(!response.ok||payload.ok===false){
    throw new CloudflareCustomsDeclarationsError(
      typeof payload.error==='string'?payload.error:'REQUEST_FAILED',response.status,
      typeof payload.existingDeclarationId==='string'?payload.existingDeclarationId:undefined,
    );
  }
  return payload as T;
}
export const cloudflareCustomsDeclarationsApi={
  list:(shipmentId:string)=>request<{ok:true;items:CloudflareCustomsDeclaration[];total:number}>(
    '/api/declarations?shipmentId='+encodeURIComponent(shipmentId),
  ),
  get:(id:string)=>request<{ok:true;declaration:CloudflareCustomsDeclaration}>(
    '/api/declarations/'+encodeURIComponent(id),
  ),
  create:(input:CloudflareCustomsDeclarationInput)=>request<{ok:true;declaration:CloudflareCustomsDeclaration}>(
    '/api/declarations',{method:'POST',body:JSON.stringify(input)},
  ),
  update:(id:string,input:Omit<CloudflareCustomsDeclarationInput,'shipmentId'>)=>request<{ok:true;declaration:CloudflareCustomsDeclaration}>(
    '/api/declarations/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(input)},
  ),
};
