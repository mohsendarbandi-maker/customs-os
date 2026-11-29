export interface PdfStudioD1Statement {
  bind(...values: unknown[]): PdfStudioD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PdfStudioD1Database {
  prepare(sql: string): PdfStudioD1Statement;
  batch(statements: PdfStudioD1Statement[]): Promise<unknown[]>;
}
export interface PdfStudioApiProfile {
  id: string;
  organization_id: string;
  role: string;
  is_active: boolean;
}
interface SampleRow {
  id: string; organization_id: string; document_type: string; sample_name: string;
  source_filename: string; source_mime_type: string; sample_hash: string; page_count: number;
  features_json: string; created_by: string; created_at: string; deleted_at: string | null;
}
interface FileSourceRow {
  id: string; folder_id: string; file_asset_id: string | null; original_name: string;
  mime_type: string; size_bytes: number; storage_path: string | null; metadata: string | Record<string, unknown> | null;
  created_at: string; relative_path: string | null;
}
const BASE = '/api/pdf-studio';
const SAMPLE_BASE = BASE + '/recognition-samples';
const ROLES = new Set(['owner','admin','broker','accountant','warehouse']);
const SAMPLE_COLUMNS = 'id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,deleted_at';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: {
  'content-type':'application/json; charset=utf-8','cache-control':'no-store, private',
  'x-content-type-options':'nosniff','referrer-policy':'same-origin',
}});
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => json({ok:false,error,...extra},status);
const sameOrigin = (request: Request, url: URL) => {
  const origin=request.headers.get('origin');
  return (!origin || origin===url.origin) && request.headers.get('sec-fetch-site')!=='cross-site';
};
const object = (value:unknown):value is Record<string,unknown> => typeof value==='object'&&value!==null&&!Array.isArray(value);
const clean = (value:unknown,max:number):string|null => {
  if(typeof value!=='string')return null;
  const text=value.normalize('NFKC').trim();
  return text?text.slice(0,max):null;
};
const parseJson = (value:unknown):Record<string,unknown> => {
  if(object(value))return value;
  if(typeof value!=='string')return {};
  try{const parsed:unknown=JSON.parse(value);return object(parsed)?parsed:{};}catch{return {};}
};
const serializeSample = (row:SampleRow) => ({
  id:row.id,document_type:row.document_type,sample_name:row.sample_name,source_filename:row.source_filename,
  page_count:Number(row.page_count),features:parseJson(row.features_json),created_at:row.created_at,
});
const serializeFile = (row:FileSourceRow) => ({
  id:row.id,folder_id:row.folder_id,file_asset_id:row.file_asset_id,original_name:row.original_name,
  mime_type:row.mime_type,size_bytes:Number(row.size_bytes||0),storage_path:row.storage_path,
  metadata:parseJson(row.metadata),created_at:row.created_at,relative_path:row.relative_path,
});
const readBody = async (request:Request):Promise<Record<string,unknown>|Response> => {
  if(Number(request.headers.get('content-length')||0)>540_000)return fail('SAMPLE_TOO_LARGE',413);
  let raw:string;
  try{raw=await request.text();}catch{return fail('INVALID_JSON',400);}
  if(new TextEncoder().encode(raw).byteLength>540_000)return fail('SAMPLE_TOO_LARGE',413);
  try{const value:unknown=JSON.parse(raw);return object(value)?value:fail('INVALID_JSON',400);}catch{return fail('INVALID_JSON',400);}
};
const validateFeatures = (value:unknown,pageCount:number):value is Record<string,unknown> => {
  if(!object(value)||value.version!==1||value.featureSource!=='local-text-and-ocr'||!Array.isArray(value.pages))return false;
  if(value.pages.length!==pageCount||value.pages.length<1||value.pages.length>100)return false;
  for(const page of value.pages){
    if(!object(page)||!Array.isArray(page.tokens)||!Array.isArray(page.anchors)||!Array.isArray(page.numericShapes))return false;
    if(page.tokens.length>80||page.anchors.length>100||page.numericShapes.length>12)return false;
    if(!page.tokens.every(token=>typeof token==='string'&&token.length>0&&token.length<=64))return false;
    if(!page.numericShapes.every(token=>typeof token==='string'&&token.length<=32))return false;
    if(!Number.isSafeInteger(page.textLength)||Number(page.textLength)<0||Number(page.textLength)>250_000)return false;
    if(!page.anchors.every(anchor=>object(anchor)&&typeof anchor.token==='string'&&anchor.token.length<=64
      &&typeof anchor.x==='number'&&Number.isFinite(anchor.x)&&anchor.x>=0&&anchor.x<=1
      &&typeof anchor.y==='number'&&Number.isFinite(anchor.y)&&anchor.y>=0&&anchor.y<=1
      &&typeof anchor.weight==='number'&&Number.isFinite(anchor.weight)&&anchor.weight>=0&&anchor.weight<=3))return false;
  }
  return true;
};
const findSampleByKey = (db:PdfStudioD1Database,org:string,type:string,hash:string) =>
  db.prepare('SELECT '+SAMPLE_COLUMNS+' FROM pdf_document_recognition_samples WHERE organization_id=? AND document_type=? AND sample_hash=? AND deleted_at IS NULL LIMIT 1')
    .bind(org,type,hash).first<SampleRow>();
const findSampleById = (db:PdfStudioD1Database,org:string,id:string) =>
  db.prepare('SELECT '+SAMPLE_COLUMNS+' FROM pdf_document_recognition_samples WHERE id=? AND organization_id=? AND deleted_at IS NULL LIMIT 1')
    .bind(id,org).first<SampleRow>();
const audit = (db:PdfStudioD1Database,request:Request,profile:PdfStudioApiProfile,action:'create'|'delete',id:string,before:unknown,after:unknown,now:string) =>
  db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE changes()>0')
    .bind(crypto.randomUUID(),profile.organization_id,profile.id,action,'pdf_document_recognition_sample',id,
      before?JSON.stringify(before):null,after?JSON.stringify(after):null,request.headers.get('cf-ray')||crypto.randomUUID(),now);

const listPdfFiles = async (db:PdfStudioD1Database,profile:PdfStudioApiProfile,url:URL):Promise<Response> => {
  const requestedLimit=Number(url.searchParams.get('limit')||100);
  const requestedOffset=Number(url.searchParams.get('offset')||0);
  if(!Number.isSafeInteger(requestedLimit)||requestedLimit<1||requestedLimit>200||
     !Number.isSafeInteger(requestedOffset)||requestedOffset<0||requestedOffset>1_000_000)return fail('INVALID_PAGINATION',400);
  const filter = 'f.organization_id=? AND f.is_archived=0 AND ' +
    "(lower(coalesce(f.mime_type,'')) IN ('application/pdf','image/png','image/jpeg') OR " +
    "lower(f.original_name) GLOB '*.pdf' OR lower(f.original_name) GLOB '*.png' OR lower(f.original_name) GLOB '*.jpg' OR lower(f.original_name) GLOB '*.jpeg')";
  const join=' FROM file_manager_files f INNER JOIN file_manager_folders d ON d.id=f.folder_id AND d.organization_id=f.organization_id WHERE ';
  try{
    const [count,rows]=await Promise.all([
      db.prepare('SELECT COUNT(*) AS total'+join+filter).bind(profile.organization_id).first<{total:number}>(),
      db.prepare('SELECT f.id,f.folder_id,f.file_asset_id,f.original_name,f.mime_type,f.size_bytes,f.storage_path,f.metadata,f.created_at,d.relative_path'+join+filter+
        ' ORDER BY f.created_at DESC,f.id DESC LIMIT ? OFFSET ?')
        .bind(profile.organization_id,requestedLimit,requestedOffset).all<FileSourceRow>(),
    ]);
    return json({ok:true,items:rows.results.map(serializeFile),total:Number(count?.total||0),limit:requestedLimit,offset:requestedOffset});
  }catch{return fail('PDF_SOURCE_LIST_UNAVAILABLE',503);}
};

const listSamples = async (db:PdfStudioD1Database,profile:PdfStudioApiProfile):Promise<Response> => {
  try{
    const rows=await db.prepare(
      'SELECT '+SAMPLE_COLUMNS+' FROM pdf_document_recognition_samples WHERE organization_id=? AND deleted_at IS NULL ORDER BY created_at DESC,id DESC LIMIT 200',
    ).bind(profile.organization_id).all<SampleRow>();
    return json({ok:true,items:rows.results.map(serializeSample)});
  }catch{return fail('PDF_RECOGNITION_SAMPLES_UNAVAILABLE',503);}
};

const createSample = async (request:Request,db:PdfStudioD1Database,profile:PdfStudioApiProfile):Promise<Response> => {
  const body=await readBody(request);if(body instanceof Response)return body;
  const documentType=clean(body.documentType,120);
  const sampleName=clean(body.sampleName,180);
  const sourceFilename=clean(body.sourceFilename,180);
  const sourceMimeType=clean(body.sourceMimeType,100)||'application/pdf';
  const sampleHash=typeof body.sampleHash==='string'?body.sampleHash.toLowerCase():'';
  const pageCount=Number(body.pageCount);
  if(!documentType||documentType.length<2)return fail('INVALID_DOCUMENT_TYPE',422);
  if(!sampleName||!sourceFilename)return fail('INVALID_SAMPLE_METADATA',422);
  if(!/^[a-f0-9]{64}$/.test(sampleHash))return fail('INVALID_SAMPLE_HASH',422);
  if(!/^[a-z0-9.+_-]+\/[a-z0-9.+_-]+$/i.test(sourceMimeType))return fail('INVALID_SAMPLE_MIME_TYPE',422);
  if(!Number.isSafeInteger(pageCount)||pageCount<1||pageCount>100)return fail('SAMPLE_PAGE_LIMIT_EXCEEDED',422,{maximumPages:100});
  if(!validateFeatures(body.features,pageCount))return fail('INVALID_SAMPLE_FEATURES',422);
  const featuresJson=JSON.stringify(body.features);
  if(new TextEncoder().encode(featuresJson).byteLength>500_000)return fail('SAMPLE_TOO_LARGE',413);
  const now=new Date().toISOString();
  const id=crypto.randomUUID();
  const minimalAudit={document_type:documentType,sample_name:sampleName,source_filename:sourceFilename,page_count:pageCount,sample_hash:sampleHash};
  try{
    await db.batch([
      db.prepare(
        'INSERT OR IGNORE INTO pdf_document_recognition_samples (id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL)',
      ).bind(id,profile.organization_id,documentType,sampleName,sourceFilename,sourceMimeType,sampleHash,pageCount,featuresJson,profile.id,now,now),
      audit(db,request,profile,'create',id,null,minimalAudit,now),
    ]);
    const saved=await findSampleByKey(db,profile.organization_id,documentType,sampleHash);
    if(!saved)return fail('PDF_SAMPLE_SAVE_NOT_CONFIRMED',500);
    const replayed=saved.id!==id;
    return json({ok:true,sample:serializeSample(saved),replayed},replayed?200:201);
  }catch{return fail('PDF_SAMPLE_SAVE_FAILED',500);}
};

const deleteSample = async (request:Request,db:PdfStudioD1Database,profile:PdfStudioApiProfile,id:string):Promise<Response> => {
  const before=await findSampleById(db,profile.organization_id,id);
  if(!before)return fail('PDF_SAMPLE_NOT_FOUND',404);
  const now=new Date().toISOString();
  const snapshot={document_type:before.document_type,sample_name:before.sample_name,source_filename:before.source_filename,sample_hash:before.sample_hash,page_count:before.page_count};
  try{
    await db.batch([
      db.prepare('UPDATE pdf_document_recognition_samples SET deleted_at=?,updated_at=? WHERE id=? AND organization_id=? AND deleted_at IS NULL')
        .bind(now,now,id,profile.organization_id),
      audit(db,request,profile,'delete',id,snapshot,null,now),
    ]);
    const stillActive=await findSampleById(db,profile.organization_id,id);
    return stillActive?fail('PDF_SAMPLE_DELETE_NOT_CONFIRMED',500):new Response(null,{status:204,headers:{'cache-control':'no-store, private'}});
  }catch{return fail('PDF_SAMPLE_DELETE_FAILED',500);}
};

const parseSampleId = (path:string):string|null|Response => {
  if(!path.startsWith(SAMPLE_BASE+'/'))return null;
  const raw=path.slice(SAMPLE_BASE.length+1);
  if(!raw||raw.includes('/'))return fail('INVALID_SAMPLE_ID',400);
  try{const id=decodeURIComponent(raw);return id&&id.length<=128&&!id.includes('/')?id:fail('INVALID_SAMPLE_ID',400);}
  catch{return fail('INVALID_SAMPLE_ID',400);}
};

export const handlePdfStudioApi = async (
  request:Request,db:PdfStudioD1Database,url:URL,profile:PdfStudioApiProfile,
):Promise<Response> => {
  if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
  if(!profile.is_active||!profile.organization_id||!profile.id||!ROLES.has(profile.role))return fail('FORBIDDEN',403);
  if(url.pathname===BASE+'/files'&&request.method==='GET')return listPdfFiles(db,profile,url);
  if(url.pathname===SAMPLE_BASE){
    if(request.method==='GET')return listSamples(db,profile);
    if(request.method==='POST')return createSample(request,db,profile);
    return fail('METHOD_NOT_ALLOWED',405,{allow:['GET','POST']});
  }
  const id=parseSampleId(url.pathname);
  if(id instanceof Response)return id;
  if(id&&request.method==='DELETE')return deleteSample(request,db,profile,id);
  if(id)return fail('METHOD_NOT_ALLOWED',405,{allow:['DELETE']});
  return fail('NOT_FOUND',404);
};
