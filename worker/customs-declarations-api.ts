import { customsWorkflowDefaults } from './customs-declaration-workflow-api';

export interface CustomsDeclarationsD1Statement {
  bind(...values: unknown[]): CustomsDeclarationsD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface CustomsDeclarationsD1Database {
  prepare(sql: string): CustomsDeclarationsD1Statement;
  batch(statements: CustomsDeclarationsD1Statement[]): Promise<Array<{meta?:{changes?:number}}>>;
}
export interface CustomsDeclarationsProfile {
  id:string;organization_id:string;role:string;is_active:boolean;client_id?:string|null;
}
type Row=Record<string,unknown>;
interface ShipmentRow extends Row {
  id:string;organization_id:string;case_id:string|null;client_id:string|null;
  customs_office_id:string|null;registration_order_id:string|null;bill_of_lading_no:string|null;
  display_name:string|null;
}
interface CustomsDataRow extends Row {
  shipment_id:string;organization_id:string;customs_office_id:string|null;customs_regime:string|null;
  vessel_type:string|null;tariff_code:string|null;cargo_description:string|null;sata_code:string|null;
}
interface FileRow extends Row {
  id:string;organization_id:string;shipment_id:string|null;client_id:string|null;
  original_name:string;mime_type:string;size_bytes:number;file_asset_id:string|null;
  storage_path:string|null;is_archived:number|boolean|null;
}
interface DeclarationRow extends Row {
  id:string;organization_id:string;case_id:string|null;shipment_id:string|null;
  kottaj_number:string;declaration_date:string;customs_path:string;
  payment_reference:string|null;total_duties_irr:number|null;customs_office_id:string|null;
  customs_regime:string|null;workflow_stage:number|null;declaration_file_name:string|null;
  declaration_file_path:string|null;declaration_file_uploaded_at:string|null;
  declaration_file_manager_file_id:string|null;created_at:string;updated_at:string;
}
const BASE='/api/declarations';
const READ_ROLES=new Set(['owner','admin','broker','accountant','warehouse','client']);
const WRITE_ROLES=new Set(['owner','admin','broker','warehouse']);
const PATHS=new Set(['green','yellow','red']);
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{
  status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, private',
    'x-content-type-options':'nosniff','referrer-policy':'same-origin'},
});
const fail=(error:string,status:number,details:Record<string,unknown>={})=>json({ok:false,error,...details},status);
const sameOrigin=(request:Request,url:URL)=>{
  const origin=request.headers.get('origin');
  return (!origin||origin===url.origin)&&request.headers.get('sec-fetch-site')!=='cross-site';
};
const bodyObject=async(request:Request):Promise<Row|Response>=>{
  if(Number(request.headers.get('content-length')||0)>64*1024)return fail('REQUEST_TOO_LARGE',413);
  try{
    const raw=await request.text();
    if(new TextEncoder().encode(raw).byteLength>64*1024)return fail('REQUEST_TOO_LARGE',413);
    const parsed:unknown=JSON.parse(raw);
    return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed as Row:fail('INVALID_JSON',400);
  }catch{return fail('INVALID_JSON',400);}
};
const cleanText=(value:unknown,max:number):string|null=>{
  if(typeof value!=='string')return null;
  const text=value.trim();
  return text?text.slice(0,max):null;
};
const parseMoney=(value:unknown):number|null|Response=>{
  if(value===null||value===undefined||value==='')return null;
  const raw=String(value).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,]/g,'').trim();
  const number=Number(raw);
  return Number.isSafeInteger(number)&&number>=0?number:fail('INVALID_TOTAL_DUTIES',400);
};
const parseDeclarationId=(pathname:string):string|null|Response=>{
  if(pathname===BASE)return null;
  if(!pathname.startsWith(BASE+'/'))return fail('NOT_FOUND',404);
  const rest=pathname.slice(BASE.length+1);
  if(!rest||rest.includes('/'))return fail('NOT_FOUND',404);
  try{
    const id=decodeURIComponent(rest);
    return id&&id.length<=128&&!id.includes('/')?id:fail('INVALID_DECLARATION_ID',400);
  }catch{return fail('INVALID_DECLARATION_ID',400);}
};
const getShipment=(db:CustomsDeclarationsD1Database,id:string,org:string)=>
  db.prepare(
    'SELECT id,organization_id,case_id,client_id,customs_office_id,registration_order_id,bill_of_lading_no,display_name '+
    'FROM shipments WHERE id=? AND organization_id=? LIMIT 1',
  ).bind(id,org).first<ShipmentRow>();
const getCustomsData=(db:CustomsDeclarationsD1Database,id:string,org:string)=>
  db.prepare(
    'SELECT shipment_id,organization_id,customs_office_id,customs_regime,vessel_type,tariff_code,cargo_description,sata_code '+
    'FROM shipment_customs_data WHERE shipment_id=? AND organization_id=? LIMIT 1',
  ).bind(id,org).first<CustomsDataRow>();
const getDeclaration=(db:CustomsDeclarationsD1Database,id:string,org:string)=>
  db.prepare(
    'SELECT d.id,d.organization_id,d.case_id,d.shipment_id,d.kottaj_number,d.declaration_date,d.customs_path,'+
    'd.payment_reference,d.total_duties_irr,d.customs_office_id,d.customs_regime,d.workflow_stage,'+
    'd.declaration_file_name,d.declaration_file_path,d.declaration_file_uploaded_at,'+
    'd.declaration_file_manager_file_id,d.created_at,d.updated_at,'+
    's.display_name AS shipment_name,s.bill_of_lading_no,sc.vessel_type,sc.tariff_code,sc.cargo_description '+
    'FROM customs_declarations d LEFT JOIN shipments s ON s.id=d.shipment_id AND s.organization_id=d.organization_id '+
    'LEFT JOIN shipment_customs_data sc ON sc.shipment_id=d.shipment_id AND sc.organization_id=d.organization_id '+
    'WHERE d.id=? AND d.organization_id=? LIMIT 1',
  ).bind(id,org).first<DeclarationRow>();
const getFile=(db:CustomsDeclarationsD1Database,id:string,org:string)=>
  db.prepare(
    'SELECT id,organization_id,shipment_id,client_id,original_name,mime_type,size_bytes,file_asset_id,storage_path,is_archived '+
    'FROM file_manager_files WHERE id=? AND organization_id=? LIMIT 1',
  ).bind(id,org).first<FileRow>();
const audit=(db:CustomsDeclarationsD1Database,profile:CustomsDeclarationsProfile,action:'create'|'update',
  id:string,before:unknown,after:unknown,requestId:string)=>
  db.prepare(
    'INSERT INTO customs_os_audit_events '+
    '(id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id) '+
    'VALUES (?,?,?,?,?,?,?,?,?)',
  ).bind(crypto.randomUUID(),profile.organization_id,profile.id,action,'customs_declaration',id,
    before==null?null:JSON.stringify(before),after==null?null:JSON.stringify(after),requestId.slice(0,180));
const resolveFile=(file:FileRow|null,shipment:ShipmentRow):{path:string|null;name:string|null;uploadedAt:string|null;id:string|null}|Response=>{
  if(!file)return fail('DECLARATION_FILE_NOT_FOUND',404);
  if(file.is_archived)return fail('DECLARATION_FILE_ARCHIVED',409);
  const sameShipment=file.shipment_id===shipment.id;
  const sameOwner=!file.shipment_id&&Boolean(shipment.client_id)&&file.client_id===shipment.client_id;
  if(!sameShipment&&!sameOwner)return fail('DECLARATION_FILE_SCOPE_MISMATCH',409);
  let metadata:Record<string,unknown>={};
  if(file.metadata&&typeof file.metadata==='object'&&!Array.isArray(file.metadata)){
    metadata=file.metadata as Record<string,unknown>;
  }else if(typeof file.metadata==='string'){
    try{
      const parsed:unknown=JSON.parse(file.metadata);
      if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))metadata=parsed as Record<string,unknown>;
    }catch{metadata={};}
  }
  const telegramFileId=typeof metadata.telegramFileId==='string'?metadata.telegramFileId.trim():'';
  const telegramMessageId=typeof metadata.telegramMessageId==='string'?metadata.telegramMessageId.trim():'';
  if(!file.file_asset_id||!file.external_message_id||!telegramFileId||!telegramMessageId)
    return fail('DECLARATION_FILE_BINARY_NOT_CONFIRMED',409);
  const path=file.storage_path||('telegram://'+file.file_asset_id);
  return {path,name:file.original_name,uploadedAt:new Date().toISOString(),id:file.id};
};
const readList=async(db:CustomsDeclarationsD1Database,shipmentId:string,org:string)=>{
  const count=await db.prepare(
    'SELECT COUNT(*) AS total FROM customs_declarations WHERE organization_id=? AND shipment_id=?',
  ).bind(org,shipmentId).first<{total:number}>();
  const result=await db.prepare(
    'SELECT id,organization_id,case_id,shipment_id,kottaj_number,declaration_date,customs_path,payment_reference,'+
    'total_duties_irr,customs_office_id,customs_regime,workflow_stage,declaration_file_name,'+
    'declaration_file_manager_file_id,created_at,updated_at FROM customs_declarations '+
    'WHERE organization_id=? AND shipment_id=? ORDER BY created_at DESC,id DESC LIMIT 50',
  ).bind(org,shipmentId).all<DeclarationRow>();
  return {items:result.results,total:Number(count?.total||0)};
};
const initializeWorkflow=(db:CustomsDeclarationsD1Database,profile:CustomsDeclarationsProfile,
  declarationId:string,customsData:CustomsDataRow,customsPath:string,now:string)=>{
  const defaults=customsWorkflowDefaults({
    customs_path:customsPath,
    customs_regime:customsData.customs_regime||'',
    vessel_type:customsData.vessel_type||'',
    cargo_description:customsData.cargo_description||'',
    tariff_code:customsData.tariff_code||'',
    sata_code:customsData.sata_code||'',
  });
  const currentStage=customsData.customs_regime==='import_definitive'?'evaluation':'documents';
  return db.prepare(
    'INSERT INTO customs_declaration_workflow '+
    '(id,organization_id,declaration_id,current_stage,evaluation_state,expertise_state,cashier_state,'+
    'loading_permit_state,exit_state,port_charges_state,procedure_state,created_by,updated_by,created_at,updated_at) '+
    'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
  ).bind(
    crypto.randomUUID(),profile.organization_id,declarationId,currentStage,
    JSON.stringify(defaults.evaluation),JSON.stringify(defaults.expertise),JSON.stringify(defaults.cashier),
    JSON.stringify(defaults.loadingPermit),JSON.stringify(defaults.exit),JSON.stringify(defaults.port),
    '{}',profile.id,profile.id,now,now,
  );
};
const validateDate=(value:unknown):string|null|Response=>{
  if(typeof value!=='string'||!value.trim())return fail('DECLARATION_DATE_REQUIRED',400);
  const time=Date.parse(value);
  if(!Number.isFinite(time))return fail('INVALID_DECLARATION_DATE',400);
  return new Date(time).toISOString();
};
const validateFile=(db:CustomsDeclarationsD1Database,shipment:ShipmentRow,org:string,fileId:unknown)=>{
  const id=cleanText(fileId,128);
  if(!id)return Promise.resolve(null);
  return getFile(db,id,org).then(file=>resolveFile(file,shipment));
};

export const handleCustomsDeclarationsApi=async(
  request:Request,db:CustomsDeclarationsD1Database,url:URL,profile:CustomsDeclarationsProfile,
):Promise<Response>=>{
  if(!profile.is_active||!profile.id||!profile.organization_id||!READ_ROLES.has(profile.role))return fail('FORBIDDEN',403);
  const id=parseDeclarationId(url.pathname);
  if(id instanceof Response)return id;
  if(request.method==='GET'){
    try{
      if(id===null){
        const shipmentId=cleanText(url.searchParams.get('shipmentId'),128);
        if(!shipmentId)return fail('SHIPMENT_ID_REQUIRED',400);
        const shipment=await getShipment(db,shipmentId,profile.organization_id);
        if(!shipment)return fail('SHIPMENT_NOT_FOUND',404);
        if(profile.role==='client'&&shipment.client_id!==profile.client_id)return fail('FORBIDDEN',403);
        return json({ok:true,...await readList(db,shipmentId,profile.organization_id)});
      }
      const declaration=await getDeclaration(db,id,profile.organization_id);
      if(!declaration)return fail('DECLARATION_NOT_FOUND',404);
      if(profile.role==='client'){
        const shipment=declaration.shipment_id?await getShipment(db,declaration.shipment_id,profile.organization_id):null;
        if(!shipment||shipment.client_id!==profile.client_id)return fail('FORBIDDEN',403);
      }
      return json({ok:true,declaration});
    }catch{return fail('CUSTOMS_DECLARATIONS_API_NOT_READY',503);}
  }
  if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
  if(!WRITE_ROLES.has(profile.role))return fail('FORBIDDEN',403);
  if(request.method!=='POST'&&request.method!=='PATCH')return fail('METHOD_NOT_ALLOWED',405,{allowed:id===null?['GET','POST']:['GET','PATCH']});
  const body=await bodyObject(request);
  if(body instanceof Response)return body;

  const shipmentId=cleanText(body.shipmentId,128);
  const shipment= id===null
    ? (shipmentId?await getShipment(db,shipmentId,profile.organization_id):null)
    : (await getDeclaration(db,id,profile.organization_id))?.shipment_id
      ? await getShipment(db,String((await getDeclaration(db,id,profile.organization_id))?.shipment_id),profile.organization_id)
      : null;
  if(!shipment)return fail(id===null?'SHIPMENT_NOT_FOUND':'DECLARATION_NOT_FOUND',404);
  const customsData=await getCustomsData(db,shipment.id,profile.organization_id);
  if(!customsData||!customsData.customs_office_id)return fail('PRE_DECLARATION_REQUIRED',409);
  if(!customsData.customs_regime)return fail('CUSTOMS_REGIME_REQUIRED',409);

  const kottaj=cleanText(body.kottajNumber,100);
  if(!kottaj)return fail('KOTTAJ_NUMBER_REQUIRED',400);
  const declarationDate=validateDate(body.declarationDate);
  if(declarationDate instanceof Response)return declarationDate;
  const customsPath=cleanText(body.customsPath,12);
  if(!customsPath||!PATHS.has(customsPath))return fail('INVALID_CUSTOMS_PATH',400);
  const paymentReference=cleanText(body.paymentReference,160);
  const totalDuties=parseMoney(body.totalDutiesIrr);
  if(totalDuties instanceof Response)return totalDuties;

  const duplicate=await db.prepare(
    'SELECT id FROM customs_declarations WHERE organization_id=? AND lower(trim(kottaj_number))=lower(trim(?))'+
    (id===null?'':' AND id<>?')+' LIMIT 1',
  ).bind(...(id===null?[profile.organization_id,kottaj]:[profile.organization_id,kottaj,id])).first<{id:string}>();
  if(duplicate)return fail('KOTTAJ_NUMBER_ALREADY_EXISTS',409,{existingDeclarationId:duplicate.id});

  const fileRequested=Object.prototype.hasOwnProperty.call(body,'declarationFileManagerFileId');
  let fileInfo:{path:string|null;name:string|null;uploadedAt:string|null;id:string|null}|null=null;
  if(fileRequested&&body.declarationFileManagerFileId){
    const resolved=await validateFile(db,shipment,profile.organization_id,body.declarationFileManagerFileId);
    if(resolved instanceof Response)return resolved;
    fileInfo=resolved;
  }
  const now=new Date().toISOString();
  const requestId=request.headers.get('cf-ray')||request.headers.get('x-request-id')||crypto.randomUUID();

  if(id===null){
    const declarationId=crypto.randomUUID();
    const after={
      id:declarationId,organization_id:profile.organization_id,case_id:shipment.case_id,shipment_id:shipment.id,
      kottaj_number:kottaj,declaration_date:declarationDate,customs_path:customsPath,
      payment_reference:paymentReference,total_duties_irr:totalDuties,
      customs_office_id:customsData.customs_office_id,customs_regime:customsData.customs_regime,
      workflow_stage:4,declaration_file_name:fileInfo?.name||null,
      declaration_file_path:fileInfo?.path||null,declaration_file_manager_file_id:fileInfo?.id||null,
    };
    try{
      const result=await db.batch([
        db.prepare(
          'INSERT INTO customs_declarations '+
          '(id,organization_id,case_id,customs_office_id,kottaj_number,declaration_date,customs_path,'+
          'total_duties_irr,created_at,updated_at,payment_reference,shipment_id,workflow_stage,customs_regime,'+
          'declaration_file_path,declaration_file_name,declaration_file_uploaded_at,declaration_file_manager_file_id) '+
          'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        ).bind(declarationId,profile.organization_id,shipment.case_id,customsData.customs_office_id,kottaj,
          declarationDate,customsPath,totalDuties,now,now,paymentReference,shipment.id,4,customsData.customs_regime,
          fileInfo?.path||null,fileInfo?.name||null,fileInfo?.uploadedAt||null,fileInfo?.id||null),
        initializeWorkflow(db,profile,declarationId,customsData,customsPath,now),
        audit(db,profile,'create',declarationId,null,after,requestId),
      ]);
      if(Number(result[0]?.meta?.changes||0)!==1)return fail('DECLARATION_WRITE_NOT_CONFIRMED',500);
      const saved=await getDeclaration(db,declarationId,profile.organization_id);
      if(!saved)return fail('DECLARATION_WRITE_NOT_CONFIRMED',500);
      return json({ok:true,declaration:saved},201);
    }catch{return fail('CUSTOMS_DECLARATION_CREATE_FAILED',503);}
  }

  const before=await getDeclaration(db,id,profile.organization_id);
  if(!before)return fail('DECLARATION_NOT_FOUND',404);
  const filePath=fileRequested?(fileInfo?.path||null):before.declaration_file_path;
  const fileName=fileRequested?(fileInfo?.name||null):before.declaration_file_name;
  const fileId=fileRequested?(fileInfo?.id||null):before.declaration_file_manager_file_id;
  const fileAt=fileRequested?(fileInfo?.uploadedAt||null):before.declaration_file_uploaded_at;
  const after={
    ...before,kottaj_number:kottaj,declaration_date:declarationDate,customs_path:customsPath,
    payment_reference:paymentReference,total_duties_irr:totalDuties,
    declaration_file_path:filePath,declaration_file_name:fileName,
    declaration_file_manager_file_id:fileId,declaration_file_uploaded_at:fileAt,
  };
  try{
    await db.batch([
      db.prepare(
        'UPDATE customs_declarations SET kottaj_number=?,declaration_date=?,customs_path=?,payment_reference=?,'+
        'total_duties_irr=?,declaration_file_path=?,declaration_file_name=?,declaration_file_uploaded_at=?,'+
        'declaration_file_manager_file_id=?,updated_at=? WHERE id=? AND organization_id=?',
      ).bind(kottaj,declarationDate,customsPath,paymentReference,totalDuties,filePath,fileName,fileAt,fileId,now,id,profile.organization_id),
      audit(db,profile,'update',id,before,after,requestId),
    ]);
    const saved=await getDeclaration(db,id,profile.organization_id);
    return saved?json({ok:true,declaration:saved}):fail('DECLARATION_WRITE_NOT_CONFIRMED',500);
  }catch{return fail('CUSTOMS_DECLARATION_UPDATE_FAILED',503);}
};
