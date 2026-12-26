export interface PreDeclarationD1Statement {
  bind(...values: unknown[]): PreDeclarationD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface PreDeclarationD1Database {
  prepare(sql: string): PreDeclarationD1Statement;
  batch(statements: PreDeclarationD1Statement[]): Promise<unknown[]>;
}
export interface PreDeclarationProfile {
  id: string; organization_id: string; role: string; is_active: boolean;
}
const BASE='/api/pre-declaration';
const ROLES=new Set(['owner','admin','broker','accountant','warehouse']);
const REGIMES=new Set(['import_definitive','export_definitive','temporary_export','import_temporary','temporary_processing','re_export','external_transit','internal_transit','re_import','cabotage','customs_warehouse','free_zone','other']);
const EVIDENCE_FIELD_KEYS=new Set(['vesselType','regNumber','regDate','packageCount','warehouseReceiptNo','warehouseReceiptDate','cargoDescription','originCountry','transactionCountry','deliveryTerm','invoiceAmount','invoiceCurrency','bankBranchCode','bankName','bankBranch','lcNumber','dutyRate','tariffCode','netWeight','grossWeight','billOfLading','sataCode','insuranceIrr']);
const evidenceBoxJson=(value:unknown):string|null=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const box=value as Record<string,unknown>;
 const coordinates=[box.x,box.y,box.width,box.height];
 if(!coordinates.every(value=>typeof value==='number'&&Number.isFinite(value)))return null;
 const [x,y,width,height]=coordinates as number[];
 if(x<0||y<0||width<=0||height<=0||x+width>100000||y+height>100000)return null;
 return JSON.stringify({x,y,width,height,coordinateSystem:'pdfjs-viewport-points'});
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
const fail=(error:string,status:number)=>json({ok:false,error},status);
const sameOrigin=(request:Request,url:URL)=>{const origin=request.headers.get('origin');return(!origin||origin===url.origin)&&request.headers.get('sec-fetch-site')!=='cross-site'};
const normalize=(value:unknown,max=200)=>typeof value==='string'&&value.trim().length<=max?value.trim():null;
const normalizeDigits=(value:string)=>Array.from(value.normalize('NFKC'),ch=>{const n=ch.codePointAt(0)||0;return n>=0x06f0&&n<=0x06f9?String(n-0x06f0):n>=0x0660&&n<=0x0669?String(n-0x0660):ch}).join('');
const parseNumber=(value:unknown)=>{if(value==null||value==='')return null;const raw=normalizeDigits(String(value)).replace(/[٬,\s]/g,'').replace(/[^0-9.\-]/g,'');if(!raw||! /^-?\d+(?:\.\d+)?$/.test(raw))return null;const n=Number(raw);return Number.isFinite(n)&&n>=0?n:null};
const parseBody=async(request:Request)=>{if(Number(request.headers.get('content-length')||0)>128*1024)return null;try{const body=await request.json() as unknown;return body&&typeof body==='object'&&!Array.isArray(body)?body as Record<string,unknown>:null}catch{return null}};
const parseId=(pathname:string)=>{const raw=pathname.slice((BASE+'/').length).split('/')[0];try{const id=decodeURIComponent(raw);return id&&id.length<=128&&!id.includes('/')?id:null}catch{return null}};
const orderNumberVariants=(value:string)=>{
 const raw=value.trim();
 const normalized=normalizeDigits(raw).replace(/[\s\u200c\u200f\u200e‐‑‒–—-]/g,'').toUpperCase();
 const persian=normalized.replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
 const arabic=normalized.replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[Number(d)]);
 return [...new Set([raw,raw.toUpperCase(),normalized,persian,arabic].filter(Boolean))];
};
const selectOrder=async(db:PreDeclarationD1Database,org:string,shipment:{registration_order_id?:string|null;case_registration_order_no?:string|null},number?:string|null)=>{
 let master:Record<string,unknown>|null=null;
 if(!number&&shipment.registration_order_id){
  master=await db.prepare('SELECT id,client_id,order_number,order_date,currency,value_amount,tariff_code,net_weight_kg,gross_weight_kg,bank_name,bank_branch,bank_branch_code,payment_instrument_code,is_closed FROM registration_orders WHERE id=? AND organization_id=? LIMIT 1').bind(shipment.registration_order_id,org).first<Record<string,unknown>>();
 }
 const source=number||String(master?.order_number||shipment.case_registration_order_no||'');
 const target=normalizeDigits(source).replace(/[\s\u200c\u200f\u200e‐‑‒–—-]/g,'').toUpperCase();
 if(!target)return master;
 const variants=orderNumberVariants(source);
 const marks=variants.map(()=>'?').join(',');
 if(!master){
  const rows=await db.prepare('SELECT id,client_id,order_number,order_date,currency,value_amount,tariff_code,net_weight_kg,gross_weight_kg,bank_name,bank_branch,bank_branch_code,payment_instrument_code,is_closed FROM registration_orders WHERE organization_id=? AND order_number IN ('+marks+') ORDER BY created_at DESC LIMIT 5').bind(org,...variants).all<Record<string,unknown>>();
  master=rows.results[0]||null;
 }
 const history=await db.prepare('SELECT bank_name,bank_branch,bank_branch_code,lc_number AS payment_instrument_code,updated_at FROM shipment_customs_data WHERE organization_id=? AND registration_order_no IN ('+marks+') ORDER BY updated_at DESC LIMIT 100').bind(org,...variants).all<Record<string,unknown>>();
 const normalizeHistoryValue=(value:unknown,key:string)=>{
  let result=String(value||'').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,' ').trim().toLocaleLowerCase('fa');
  if(key==='bank_name')result=result.replace(/^بانک\s+/u,'');
  if(key==='bank_branch_code')result=result.replace(/\D/g,'');
  return result;
 };
 const pickHistory=(key:string)=>{
  const groups=new Map<string,{count:number;value:string;latest:number}>();
  for(const row of history.results){
   const value=String(row[key]||'').trim();if(!value)continue;
   const normalized=normalizeHistoryValue(value,key);if(!normalized)continue;
   const latest=row.updated_at?Date.parse(String(row.updated_at))||0:0;
   const existing=groups.get(normalized);
   if(existing){existing.count++;if(latest>=existing.latest){existing.value=key==='bank_branch_code'?normalized:value;existing.latest=latest}}
   else groups.set(normalized,{count:1,value:key==='bank_branch_code'?normalized:value,latest});
  }
  const ranked=[...groups.entries()].sort((left,right)=>right[1].count-left[1].count||right[1].latest-left[1].latest||left[0].localeCompare(right[0]));
  return {value:ranked[0]?.[1].value||null,conflict:ranked.length>1};
 };
 const detailLabels:Record<string,string>={bank_name:'نام بانک',bank_branch:'نام شعبه',bank_branch_code:'کد شعبه',payment_instrument_code:'شماره اعتبار/ابزار پرداخت'};
 const detailKeys=Object.keys(detailLabels);
 const resolved=Object.fromEntries(detailKeys.map(key=>[key,pickHistory(key)])) as Record<string,{value:string|null;conflict:boolean}>;
 if(!master&&!history.results.length)return null;
 const conflicts=detailKeys.filter(key=>resolved[key].conflict).map(key=>detailLabels[key]);
 const pick=(key:string)=>String(master?.[key]||'').trim()||resolved[key].value;
 return {...(master||{}),id:master?.id||null,client_id:master?.client_id||null,order_number:master?.order_number||target,bank_name:pick('bank_name'),bank_branch:pick('bank_branch'),bank_branch_code:pick('bank_branch_code'),payment_instrument_code:pick('payment_instrument_code'),legacy_source_count:history.results.length,legacy_conflicts:conflicts};
};
const loadStage=async(db:PreDeclarationD1Database,profile:PreDeclarationProfile,shipmentId:string,orderNumber?:string|null)=>{
 const shipment=await db.prepare(
  'SELECT s.id,s.organization_id,COALESCE(s.client_id,c.client_id) AS client_id,s.registration_order_id,COALESCE(s.customs_office_id,c.customs_office_id) AS customs_office_id,c.customs_regime AS case_customs_regime,s.case_id,s.shipping_line,s.bill_of_lading_no,s.cargo_count,s.cargo_count_unit,s.net_weight_kg,s.gross_weight_kg,s.current_status,s.display_name,c.registration_order_no AS case_registration_order_no,cl.name AS client_name '+
  'FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id LEFT JOIN clients cl ON cl.id=COALESCE(s.client_id,c.client_id) AND cl.organization_id=s.organization_id WHERE s.id=? AND s.organization_id=? LIMIT 1'
 ).bind(shipmentId,profile.organization_id).first<Record<string,unknown>>();
 if(!shipment)return null;
 const [canonical,legacy,saved,offices,order,evidence,registrationOrders]=await Promise.all([
  db.prepare("SELECT d.id,d.shipment_id,d.document_name,d.original_file_name,d.storage_path,d.mime_type,d.file_size_bytes AS size_bytes,d.document_type,d.document_number,d.issue_date,d.issue_date_shamsi,d.invoice_amount,d.invoice_currency,d.tags,d.operation_sections,d.storage_backend,COALESCE(d.file_asset_id,(SELECT COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) FROM file_manager_files f WHERE f.organization_id=d.organization_id AND (f.shipment_document_id=d.id OR f.customs_document_id=d.id) AND COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) IS NOT NULL AND EXISTS (SELECT 1 FROM file_locations fl WHERE fl.organization_id=f.organization_id AND fl.file_asset_id=COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) AND fl.availability_status='available') ORDER BY CASE WHEN COALESCE(f.is_archived,0)=0 THEN 0 ELSE 1 END,f.created_at DESC LIMIT 1)) AS file_asset_id,d.folder_id,d.created_at,d.extraction_status,d.extraction_error FROM shipment_documents d WHERE d.shipment_id=? AND d.organization_id=? AND COALESCE(d.is_archived,0)=0 ORDER BY d.created_at ASC").bind(shipmentId,profile.organization_id).all<Record<string,unknown>>(),
  db.prepare("SELECT d.id,d.shipment_id,d.display_name,d.original_name,d.storage_path,d.mime_type,d.size_bytes,d.document_type,d.document_number,d.issue_date,d.issue_date_shamsi,d.invoice_amount,d.currency,d.status,d.tags,d.storage_backend,COALESCE(d.file_asset_id,(SELECT COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) FROM file_manager_files f WHERE f.organization_id=d.organization_id AND (f.customs_document_id=d.id OR f.shipment_document_id=d.id) AND COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) IS NOT NULL AND EXISTS (SELECT 1 FROM file_locations fl WHERE fl.organization_id=f.organization_id AND fl.file_asset_id=COALESCE(f.file_asset_id,json_extract(f.metadata,'$.legacyArchiveFileAssetId')) AND fl.availability_status='available') ORDER BY CASE WHEN COALESCE(f.is_archived,0)=0 THEN 0 ELSE 1 END,f.created_at DESC LIMIT 1)) AS file_asset_id,d.folder_id,d.created_at,d.extraction AS extraction_json FROM customs_documents d WHERE d.shipment_id=? AND d.organization_id=? AND COALESCE(d.is_archived,0)=0 ORDER BY d.created_at ASC").bind(shipmentId,profile.organization_id).all<Record<string,unknown>>(),
  db.prepare('SELECT * FROM shipment_customs_data WHERE shipment_id=? AND organization_id=? LIMIT 1').bind(shipmentId,profile.organization_id).first<Record<string,unknown>>(),
  db.prepare('SELECT id,code,name,city,is_active,organization_id FROM customs_offices WHERE (organization_id IS NULL OR organization_id=?) AND (is_active=1 OR id=?) ORDER BY name').bind(profile.organization_id,shipment.customs_office_id||'').all<Record<string,unknown>>(),
  selectOrder(db,profile.organization_id,shipment,orderNumber),
  db.prepare('SELECT id,shipment_id,document_id,document_source,field_key,extracted_value,quoted_text,page_number,bounding_box_json,source_method,provider,verification_status,confirmed_value,confirmed_by,confirmed_at,created_at,updated_at FROM declaration_field_evidence WHERE organization_id=? AND shipment_id=? ORDER BY created_at ASC LIMIT 500').bind(profile.organization_id,shipmentId).all<Record<string,unknown>>(),
  db.prepare('SELECT id,client_id,order_number,order_date,currency,value_amount,tariff_code,net_weight_kg,gross_weight_kg,bank_name,bank_branch,bank_branch_code,payment_instrument_code,is_closed FROM registration_orders WHERE organization_id=? AND (client_id=? OR client_id IS NULL OR id=?) AND (COALESCE(is_closed,0)=0 OR id=?) ORDER BY created_at DESC,id DESC LIMIT 200').bind(profile.organization_id,String(shipment.client_id||''),String(shipment.registration_order_id||''),String(shipment.registration_order_id||'')).all<Record<string,unknown>>(),
 ]);
 const canonicalDocs=canonical.results.map(d=>({...d,document_name:d.document_name||d.original_file_name||'سند',original_file_name:d.original_file_name||d.document_name||'سند',source:'shipment_documents'}));
 const ids=new Set(canonicalDocs.map(d=>String(d.id)));
 const legacyDocs=legacy.results.filter(d=>!ids.has(String(d.id))).map(d=>({...d,document_name:d.display_name||d.original_name||'سند',original_file_name:d.original_name||d.display_name||'سند',extraction:d.extraction_json,source:'customs_documents'}));
 return {shipment,clientName:shipment.client_name||'',registrationOrder:order,registrationOrders:registrationOrders.results.map(item=>({...item,is_closed:Number(item.is_closed)===1})),offices:offices.results.map(o=>({...o,is_active:Boolean(o.is_active)})),saved,documents:[...canonicalDocs,...legacyDocs],fieldEvidence:evidence.results};
};
const linkRegistrationOrder=async(db:PreDeclarationD1Database,request:Request,profile:PreDeclarationProfile,shipmentId:string,body:Record<string,unknown>)=>{
 if(!['owner','admin','broker','warehouse'].includes(profile.role))return fail('REGISTRATION_ORDER_LINK_FORBIDDEN',403);
 if(!Object.prototype.hasOwnProperty.call(body,'registrationOrderId'))return fail('REGISTRATION_ORDER_ID_REQUIRED',422);
 const rawId=body.registrationOrderId;
 const orderId=rawId==null||rawId===''?null:normalize(rawId,128);
 if(rawId!=null&&rawId!==''&&!orderId)return fail('INVALID_REGISTRATION_ORDER_ID',422);
 const shipment=await db.prepare(
  'SELECT s.id,COALESCE(s.client_id,c.client_id) AS client_id,s.registration_order_id FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id WHERE s.id=? AND s.organization_id=? LIMIT 1'
 ).bind(shipmentId,profile.organization_id).first<Record<string,unknown>>();
 if(!shipment)return fail('SHIPMENT_NOT_FOUND',404);
 let order:Record<string,unknown>|null=null;
 if(orderId){
  order=await db.prepare('SELECT id,client_id,order_number,is_closed FROM registration_orders WHERE id=? AND organization_id=? LIMIT 1')
   .bind(orderId,profile.organization_id).first<Record<string,unknown>>();
  if(!order)return fail('REGISTRATION_ORDER_NOT_FOUND',404);
  if(Number(order.is_closed)===1)return fail('REGISTRATION_ORDER_CLOSED',409);
  if(order.client_id&&order.client_id!==shipment.client_id)return fail('REGISTRATION_ORDER_CLIENT_MISMATCH',409);
 }
 const now=new Date().toISOString();
 const beforeId=shipment.registration_order_id||null;
 if(beforeId===orderId)return json({ok:true,saved:true,unchanged:true,registrationOrder:orderId?await selectOrder(db,profile.organization_id,{registration_order_id:orderId},null):null});
 await db.batch([
  db.prepare('UPDATE shipments SET registration_order_id=?,updated_at=? WHERE id=? AND organization_id=?')
   .bind(orderId,now,shipmentId,profile.organization_id),
  db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id) VALUES (?,?,?,?,?,?,?,?,?)')
   .bind(crypto.randomUUID(),profile.organization_id,profile.id,'update','shipment_registration_order',shipmentId,JSON.stringify({registration_order_id:beforeId}),JSON.stringify({registration_order_id:orderId,order_number:order?.order_number||null}),request.headers.get('cf-ray')||crypto.randomUUID()),
 ]);
 const linked=orderId?await selectOrder(db,profile.organization_id,{registration_order_id:orderId},null):null;
 return json({ok:true,saved:true,shipmentId,registrationOrder:linked});
};

const PRE_DECLARATION_REVIEW_FIELDS=[
 ['vesselType','vessel_type',false,'نوع کشتی'],
 ['regNumber','registration_order_no',false,'شماره ثبت سفارش'],
 ['regDate','registration_order_date_shamsi',false,'تاریخ ثبت سفارش'],
 ['packageCount','package_count',false,'تعداد'],
 ['warehouseReceiptNo','warehouse_receipt_no',false,'شماره قبض انبار'],
 ['warehouseReceiptDate','warehouse_receipt_date_shamsi',false,'تاریخ قبض انبار'],
 ['cargoDescription','cargo_description',false,'شرح کالا'],
 ['originCountry','origin_country',false,'کشور مبدأ'],
 ['transactionCountry','transaction_country',false,'کشور طرف معامله'],
 ['deliveryTerm','delivery_term',false,'شرایط تحویل'],
 ['invoiceAmount','invoice_amount',false,'مبلغ کل فاکتور'],
 ['invoiceCurrency','invoice_currency',false,'ارز'],
 ['bankBranchCode','bank_branch_code',false,'کد شعبه بانک'],
 ['bankName','bank_name',false,'نام بانک'],
 ['bankBranch','bank_branch',false,'شعبه بانک'],
 ['lcNumber','lc_number',true,'شماره ابزار پرداخت / اعتبار اسنادی'],
 ['dutyRate','duty_rate',false,'ماخذ حقوق ورودی'],
 ['tariffCode','tariff_code',false,'کد تعرفه کالا'],
 ['netWeight','net_weight_kg',false,'وزن خالص'],
 ['grossWeight','gross_weight_kg',false,'وزن ناخالص'],
 ['billOfLading','bill_of_lading',false,'شماره بارنامه'],
 ['sataCode','sata_code',true,'کد ساتا'],
 ['insuranceIrr','insurance_irr',true,'مبلغ بیمه'],
] as const;
const normalizeReviewValue=(value:unknown,key?:string)=>{const raw=normalizeDigits(String(value??'').normalize('NFKC'));if(key&&['packageCount','invoiceAmount','dutyRate','netWeight','grossWeight','insuranceIrr'].includes(key)){const match=raw.replace(/[٬,،\\s]/g,'').match(/-?\\d+(?:\\.\\d+)?/);if(match){const number=Number(match[0]);if(Number.isFinite(number))return String(number)}}return raw.replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\\u064B-\\u065F\\u0670]/g,'').replace(/[\\u200c\\u200e\\u200f]/g,'').toLocaleLowerCase('fa').replace(/[\\s,٬،:：؛;._/\\\\()\\-–—]+/g,'').trim()};
const buildPreDeclarationReviewComparison=(saved:Record<string,unknown>|null,customs:Record<string,unknown>)=>PRE_DECLARATION_REVIEW_FIELDS.map(([key,column,optional,label])=>{
 const stage2Value=String(saved?.[column]??'').trim();
 const customsValue=String(customs[key]??'').trim();
 let status:string;
 if(!stage2Value&&!customsValue&&optional)status='optional_empty';
 else if(!stage2Value)status='missing_stage2';
 else if(!customsValue)status='missing_customs';
 else status=normalizeReviewValue(stage2Value,key)===normalizeReviewValue(customsValue,key)?'match':'mismatch';
 return {key,label,stage2Value,customsValue,status};
});
const reviewCanApprove=(rows:Array<{status:string}>)=>rows.length===PRE_DECLARATION_REVIEW_FIELDS.length&&rows.every(row=>row.status==='match'||row.status==='optional_empty');
const parseReviewValues=(value:unknown)=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const source=value as Record<string,unknown>,result:Record<string,string>={};
 for(const [key] of PRE_DECLARATION_REVIEW_FIELDS){
  const raw=source[key];
  if(raw==null||raw==='')continue;
  if(typeof raw!=='string'||raw.length>4000)return null;
  result[key]=raw.trim();
 }
 return result;
};
const loadPreDeclarationComparisonValues=async(db:PreDeclarationD1Database,profile:PreDeclarationProfile,shipmentId:string)=>{
 const [saved,shipment]=await Promise.all([
  db.prepare('SELECT * FROM shipment_customs_data WHERE organization_id=? AND shipment_id=? LIMIT 1').bind(profile.organization_id,shipmentId).first<Record<string,unknown>>(),
  db.prepare('SELECT s.registration_order_id,c.registration_order_no AS case_registration_order_no FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id WHERE s.id=? AND s.organization_id=? LIMIT 1').bind(shipmentId,profile.organization_id).first<Record<string,unknown>>(),
 ]);
 const result:Record<string,unknown>={...(saved||{})};
 if(!shipment)return saved;
 const order=await selectOrder(db,profile.organization_id,shipment,null);
 const fallback=(column:string,value:unknown)=>{if(!String(result[column]??'').trim()&&value!=null)result[column]=value};
 fallback('registration_order_no',order?.order_number);
 fallback('bank_name',order?.bank_name);
 fallback('bank_branch',order?.bank_branch);
 fallback('bank_branch_code',order?.bank_branch_code);
 fallback('lc_number',order?.payment_instrument_code);
 return result;
};
const handleCustomsPreDeclarationReview=async(db:PreDeclarationD1Database,request:Request,profile:PreDeclarationProfile,shipmentId:string)=>{
 const path=BASE+'/'+shipmentId+'/customs-pre-declaration-review';
 if(request.method==='GET'){
  const row=await db.prepare('SELECT id,file_asset_id,document_name,extracted_values_json,status,created_by,approved_by,approved_at,created_at,updated_at FROM customs_pre_declaration_reviews WHERE organization_id=? AND shipment_id=? ORDER BY created_at DESC LIMIT 1').bind(profile.organization_id,shipmentId).first<Record<string,unknown>>();
  if(!row)return json({ok:true,review:null});
  const saved=await loadPreDeclarationComparisonValues(db,profile,shipmentId);
  let extracted:Record<string,string>={};try{extracted=JSON.parse(String(row.extracted_values_json||'{}'))}catch{}
  return json({ok:true,review:{...row,extractedValues:extracted,comparison:buildPreDeclarationReviewComparison(saved,extracted)}});
 }
 if(request.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
 const body=await parseBody(request);if(!body)return fail('INVALID_JSON_BODY',400);
 const action=normalize(body.action,20);
 if(action==='save'){
  if(!['owner','admin','broker','warehouse'].includes(profile.role))return fail('PRE_DECLARATION_REVIEW_WRITE_FORBIDDEN',403);
  const asset=normalize(body.fileAssetId,256),name=normalize(body.documentName,240),values=parseReviewValues(body.extractedValues);
  if(!asset||!name||!values)return fail('INVALID_PRE_DECLARATION_REVIEW',422);
  const [shipment,file,saved]=await Promise.all([
   db.prepare('SELECT id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(shipmentId,profile.organization_id).first<{id:string}>(),
   db.prepare("SELECT file_asset_id,original_name FROM file_manager_files WHERE file_asset_id=? AND shipment_id=? AND organization_id=? AND document_type='CUSTOMS_DECLARATION_PRINT' AND COALESCE(is_archived,0)=0 LIMIT 1").bind(asset,shipmentId,profile.organization_id).first<Record<string,unknown>>(),
   loadPreDeclarationComparisonValues(db,profile,shipmentId),
  ]);
  if(!shipment)return fail('SHIPMENT_NOT_FOUND',404);
  if(!file)return fail('PRE_DECLARATION_FILE_NOT_FOUND',404);
  const comparison=buildPreDeclarationReviewComparison(saved,values);
  const id=crypto.randomUUID(),now=new Date().toISOString();
  await db.batch([
   db.prepare("UPDATE customs_pre_declaration_reviews SET status='superseded',updated_at=? WHERE organization_id=? AND shipment_id=? AND status='approved'").bind(now,profile.organization_id,shipmentId),
   db.prepare('INSERT INTO customs_pre_declaration_reviews (id,organization_id,shipment_id,file_asset_id,document_name,extracted_values_json,comparison_json,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(id,profile.organization_id,shipmentId,asset,name,JSON.stringify(values),JSON.stringify(comparison),'pending',profile.id,now,now),
   db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,after_json,request_id) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,profile.id,'create','customs_pre_declaration_review',id,JSON.stringify({shipment_id:shipmentId,file_asset_id:asset,document_name:name,comparison_status:comparison.map(row=>({key:row.key,status:row.status}))}),request.headers.get('cf-ray')||crypto.randomUUID()),
  ]);
  return json({ok:true,saved:true,review:{id,file_asset_id:asset,document_name:name,extractedValues:values,comparison,status:'pending',created_at:now}});
 }
 if(action==='approve'){
  if(!['owner','admin'].includes(profile.role))return fail('PRE_DECLARATION_REVIEW_APPROVAL_FORBIDDEN',403);
  const reviewId=normalize(body.reviewId,128);if(!reviewId)return fail('INVALID_PRE_DECLARATION_REVIEW_ID',422);
  const [row,saved]=await Promise.all([
   db.prepare('SELECT id,file_asset_id,document_name,extracted_values_json,status FROM customs_pre_declaration_reviews WHERE id=? AND organization_id=? AND shipment_id=? LIMIT 1').bind(reviewId,profile.organization_id,shipmentId).first<Record<string,unknown>>(),
   loadPreDeclarationComparisonValues(db,profile,shipmentId),
  ]);
  if(!row)return fail('PRE_DECLARATION_REVIEW_NOT_FOUND',404);
  if(row.status!=='pending')return fail('PRE_DECLARATION_REVIEW_NOT_PENDING',409);
  let values:Record<string,string>={};try{values=JSON.parse(String(row.extracted_values_json||'{}'))}catch{return fail('INVALID_PRE_DECLARATION_REVIEW_DATA',409)}
  const comparison=buildPreDeclarationReviewComparison(saved,values);
  if(!reviewCanApprove(comparison))return json({ok:false,error:'PRE_DECLARATION_REVIEW_HAS_UNRESOLVED_FIELDS',comparison},409);
  const now=new Date().toISOString();
  const updated=await db.prepare("UPDATE customs_pre_declaration_reviews SET status='approved',approved_by=?,approved_at=?,comparison_json=?,updated_at=? WHERE id=? AND organization_id=? AND shipment_id=? AND status='pending'").bind(profile.id,now,JSON.stringify(comparison),now,reviewId,profile.organization_id,shipmentId).run();
  if((updated.meta?.changes??0)!==1)return fail('PRE_DECLARATION_REVIEW_NOT_PENDING',409);
  await db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,after_json,request_id) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,profile.id,'approve','customs_pre_declaration_review',reviewId,JSON.stringify({shipment_id:shipmentId,file_asset_id:row.file_asset_id,approved_at:now}),request.headers.get('cf-ray')||crypto.randomUUID()).run();
  return json({ok:true,approved:true,review:{id:reviewId,status:'approved',approved_by:profile.id,approved_at:now,comparison}});
 }
 return fail('INVALID_PRE_DECLARATION_REVIEW_ACTION',422);
};

const saveStage=async(db:PreDeclarationD1Database,request:Request,profile:PreDeclarationProfile,shipmentId:string,body:Record<string,unknown>)=>{
 if(!['owner','admin','broker','warehouse'].includes(profile.role))return fail('PRE_DECLARATION_WRITE_FORBIDDEN',403);
 const shipment=await db.prepare('SELECT id,case_id FROM shipments WHERE id=? AND organization_id=? LIMIT 1').bind(shipmentId,profile.organization_id).first<{id:string;case_id:string|null}>();
 if(!shipment)return fail('SHIPMENT_NOT_FOUND',404);
 const officeId=normalize(body.customsOfficeId,128);
 const regime=normalize(body.customsRegime,50);
 if(!officeId)return fail('CUSTOMS_OFFICE_REQUIRED',422);
 if(!regime||!REGIMES.has(regime))return fail('INVALID_CUSTOMS_REGIME',422);
 const office=await db.prepare('SELECT id FROM customs_offices WHERE id=? AND is_active=1 AND (organization_id IS NULL OR organization_id=?) LIMIT 1').bind(officeId,profile.organization_id).first<{id:string}>();
 if(!office)return fail('CUSTOMS_OFFICE_NOT_FOUND',404);

 const raw=body.values&&typeof body.values==='object'&&!Array.isArray(body.values)?body.values as Record<string,unknown>:{};
 const text=(key:string,max=1000)=>normalize(raw[key],max);
 const numeric=(key:string)=>parseNumber(raw[key]);
 const values={
  vessel_type:text('vesselType',40),registration_order_no:text('regNumber',100),registration_order_date_shamsi:text('regDate',32),
  package_count:numeric('packageCount'),warehouse_receipt_no:text('warehouseReceiptNo',120),warehouse_receipt_date_shamsi:text('warehouseReceiptDate',32),
  cargo_description:text('cargoDescription',4000),origin_country:text('originCountry',160),transaction_country:text('transactionCountry',160),
  delivery_term:text('deliveryTerm',100),invoice_amount:numeric('invoiceAmount'),invoice_currency:text('invoiceCurrency',12),
  bank_branch_code:text('bankBranchCode',40),bank_name:text('bankName',120),bank_branch:text('bankBranch',160),lc_number:text('lcNumber',120),
  sata_code:text('sataCode',120),duty_rate:numeric('dutyRate'),tariff_code:text('tariffCode',32),
  net_weight_kg:numeric('netWeight'),gross_weight_kg:numeric('grossWeight'),bill_of_lading:text('billOfLading',120),
  insurance_irr:numeric('insuranceIrr'),required_documents:normalize(body.needed,4000),source_method:normalize(body.sourceMethod,40)||'manual',
  source_text:normalize(body.sourceText,20000),customs_office_id:officeId,customs_regime:regime,
 };
 if(values.net_weight_kg!=null&&values.gross_weight_kg!=null&&values.gross_weight_kg<values.net_weight_kg)return fail('GROSS_WEIGHT_BELOW_NET_WEIGHT',422);
 const now=new Date().toISOString();
 const columns=Object.keys(values);
 const updates=columns.filter(k=>k!=='customs_office_id'&&k!=='customs_regime').map(k=>k+'=excluded.'+k).join(',');
 const insert=db.prepare('INSERT INTO shipment_customs_data (shipment_id,organization_id,'+columns.join(',')+',created_by,created_at,updated_at) VALUES ('+Array(2+columns.length+3).fill('?').join(',')+') ON CONFLICT(shipment_id) DO UPDATE SET '+updates+',customs_office_id=excluded.customs_office_id,customs_regime=excluded.customs_regime,updated_at=excluded.updated_at')
  .bind(shipmentId,profile.organization_id,...columns.map(k=>(values as Record<string,unknown>)[k]),profile.id,now,now);
 const statements=[insert,db.prepare('UPDATE shipments SET customs_office_id=?,updated_at=? WHERE id=? AND organization_id=?').bind(officeId,now,shipmentId,profile.organization_id)];
 if(shipment.case_id)statements.push(db.prepare('UPDATE cases SET customs_office_id=?,customs_regime=?,updated_at=? WHERE id=? AND organization_id=?').bind(officeId,regime,now,shipment.case_id,profile.organization_id));
 statements.push(db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,after_json,request_id) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,profile.id,'update','shipment_customs_data',shipmentId,JSON.stringify({...values,shipment_id:shipmentId}),request.headers.get('cf-ray')||crypto.randomUUID()));
 await db.batch(statements);
 return json({ok:true,saved:true});
};
const saveExtractions=async(db:PreDeclarationD1Database,profile:PreDeclarationProfile,shipmentId:string,body:Record<string,unknown>)=>{
 const documentId=normalize(body.documentId,128);
 const status=normalize(body.status,20);
 const error=normalize(body.error,1000);
 const fields=Array.isArray(body.fields)?body.fields.slice(0,40):[];
 const evidenceItems=Array.isArray(body.evidence)?body.evidence.slice(0,40):[];
 if(body.evidence!==undefined&&!Array.isArray(body.evidence))return fail('INVALID_FIELD_EVIDENCE',422);
 if(!documentId||!['processing','completed','failed'].includes(status||''))return fail('INVALID_EXTRACTION_INPUT',422);
 const [canonical,legacy]=await Promise.all([
  db.prepare('SELECT id FROM shipment_documents WHERE id=? AND shipment_id=? AND organization_id=? LIMIT 1').bind(documentId,shipmentId,profile.organization_id).first<{id:string}>(),
  db.prepare('SELECT id FROM customs_documents WHERE id=? AND shipment_id=? AND organization_id=? LIMIT 1').bind(documentId,shipmentId,profile.organization_id).first<{id:string}>(),
 ]);
 if(!canonical&&!legacy)return fail('DOCUMENT_NOT_FOUND',404);
 const evidenceProvider=normalize(body.provider,80);
 if(evidenceProvider&&!['cloudflare','grok','openai','gemini'].includes(evidenceProvider))return fail('INVALID_EVIDENCE_PROVIDER',422);
 const seenEvidenceKeys=new Set<string>();
 const preparedEvidence:Array<{key:string;value:string;quote:string;page:number|null;box:string|null;method:'pdf_text'|'ocr_word_box'|'manual';status:'pending'|'no_source'}>=[];
 for(const item of evidenceItems){
  if(!item||typeof item!=='object'||Array.isArray(item))return fail('INVALID_FIELD_EVIDENCE',422);
  const evidence=item as Record<string,unknown>;
  const key=normalize(evidence.key,120),value=normalize(evidence.value,4000);
  const quote=normalize(evidence.quotedText,4000)||'';
  const pageValue=evidence.pageNumber,method=normalize(evidence.sourceMethod,40);
  const box=evidenceBoxJson(evidence.boundingBox);
  const evidenceStatus=normalize(evidence.verificationStatus,20)||'pending';
  if(!key||!EVIDENCE_FIELD_KEYS.has(key)||!value)return fail('INVALID_FIELD_EVIDENCE',422);
  if(seenEvidenceKeys.has(key))return fail('DUPLICATE_FIELD_EVIDENCE',422);
  if(evidenceStatus==='no_source'){
   if(pageValue!==null||evidence.boundingBox!==null||quote||!(method==='manual'||method===null))return fail('INVALID_FIELD_EVIDENCE',422);
   seenEvidenceKeys.add(key);preparedEvidence.push({key,value,quote:'',page:null,box:null,method:'manual',status:'no_source'});
   continue;
  }
  const page=Number(pageValue);
  if(evidenceStatus!=='pending'||!quote||!Number.isSafeInteger(page)||page<1||page>100000||!box||!(method==='pdf_text'||method==='ocr_word_box'))return fail('INVALID_FIELD_EVIDENCE',422);
  seenEvidenceKeys.add(key);preparedEvidence.push({key,value,quote,page,box,method,status:'pending'});
 }
 const now=new Date().toISOString();
 const statements:PreDeclarationD1Statement[]=[];
 if(canonical)statements.push(db.prepare('UPDATE shipment_documents SET extraction_status=?,extraction_error=?,extraction_started_at=CASE WHEN ?=\'processing\' THEN ? ELSE extraction_started_at END,extraction_completed_at=CASE WHEN ? IN (\'completed\',\'failed\') THEN ? ELSE extraction_completed_at END,updated_at=? WHERE id=? AND shipment_id=? AND organization_id=?').bind(status,error,status,now,status,now,now,documentId,shipmentId,profile.organization_id));
 if(legacy&&status==='completed')statements.push(db.prepare('UPDATE customs_documents SET extraction=?,extraction_confidence=NULL,updated_at=? WHERE id=? AND shipment_id=? AND organization_id=?').bind(JSON.stringify(body.result||{}),now,documentId,shipmentId,profile.organization_id));
 if(status==='completed'){
  for(const item of fields){
   if(!item||typeof item!=='object')continue;
   const f=item as Record<string,unknown>,key=normalize(f.key,120),value=normalize(f.value,4000);
   if(!key||!value)continue;
   statements.push(db.prepare('DELETE FROM shipment_document_extractions WHERE organization_id=? AND shipment_id=? AND document_id=? AND field_key=?').bind(profile.organization_id,shipmentId,documentId,key));
   statements.push(db.prepare('INSERT INTO shipment_document_extractions (id,organization_id,shipment_id,document_id,field_key,field_label,extracted_value,source_text,confidence,page_number,extraction_method,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,shipmentId,documentId,key,normalize(f.label,120)||key,value,normalize(f.sourceText,4000),typeof f.confidence==='number'?f.confidence:null,Number.isSafeInteger(f.page)?f.page:1,normalize(f.method,80)||'local-pdf-ocr',now,now));
  }
  for(const item of preparedEvidence){
   if(item.status==='no_source'){
    statements.push(db.prepare('DELETE FROM declaration_field_evidence WHERE organization_id=? AND shipment_id=? AND document_id IS NULL AND field_key=? AND verification_status=?').bind(profile.organization_id,shipmentId,item.key,'no_source'));
   }else{
    statements.push(db.prepare('DELETE FROM declaration_field_evidence WHERE organization_id=? AND shipment_id=? AND document_id=? AND field_key=? AND verification_status=?').bind(profile.organization_id,shipmentId,documentId,item.key,'pending'));
    statements.push(db.prepare('DELETE FROM declaration_field_evidence WHERE organization_id=? AND shipment_id=? AND document_id IS NULL AND field_key=? AND verification_status=?').bind(profile.organization_id,shipmentId,item.key,'no_source'));
   }
   statements.push(db.prepare('INSERT INTO declaration_field_evidence (id,organization_id,shipment_id,declaration_id,document_id,document_source,field_key,extracted_value,quoted_text,page_number,bounding_box_json,source_method,provider,verification_status,confirmed_value,confirmed_by,confirmed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,shipmentId,null,item.status==='no_source'?null:documentId,canonical?'shipment_documents':'customs_documents',item.key,item.value,item.quote,item.page,item.box,item.method,evidenceProvider,item.status,null,null,null,now,now));
  }
 }
 if(statements.length)await db.batch(statements);
 return json({ok:true,saved:true,evidenceSaved:preparedEvidence.length});
};
const normalizeEvidenceMatch=(value:string)=>Array.from(value.normalize('NFKC'),ch=>{
 const code=ch.codePointAt(0)||0;
 return code>=0x06f0&&code<=0x06f9?String(code-0x06f0):code>=0x0660&&code<=0x0669?String(code-0x0660):ch;
}).join('').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[^\p{L}\p{N}]/gu,'').toLocaleLowerCase('fa');
const verifyFieldEvidence=async(db:PreDeclarationD1Database,request:Request,profile:PreDeclarationProfile,shipmentId:string,evidenceId:string,body:Record<string,unknown>)=>{
 if(!['owner','admin','broker','accountant','warehouse'].includes(profile.role))return fail('FIELD_EVIDENCE_WRITE_FORBIDDEN',403);
 const action=normalize(body.action,20);
 if(action!=='confirm'&&action!=='edit')return fail('INVALID_FIELD_EVIDENCE_ACTION',422);
 const evidence=await db.prepare('SELECT id,document_id,field_key,extracted_value,quoted_text,verification_status FROM declaration_field_evidence WHERE id=? AND organization_id=? AND shipment_id=? LIMIT 1')
  .bind(evidenceId,profile.organization_id,shipmentId).first<Record<string,unknown>>();
 if(!evidence)return fail('FIELD_EVIDENCE_NOT_FOUND',404);
 if(evidence.verification_status!=='pending'||!evidence.document_id)return fail('FIELD_EVIDENCE_NOT_PENDING',409);
 const confirmedValue=action==='confirm'?normalize(evidence.extracted_value,4000):normalize(body.confirmedValue,4000);
 if(action==='confirm'){
  const candidate=normalizeEvidenceMatch(String(evidence.extracted_value||''));
  const source=normalizeEvidenceMatch(String(evidence.quoted_text||''));
  if(!candidate||!source||!source.includes(candidate))return fail('FIELD_EVIDENCE_SOURCE_MISMATCH',409);
 }
 if(!confirmedValue)return fail('CONFIRMED_VALUE_REQUIRED',422);
 const now=new Date().toISOString();
 const verificationStatus=action==='confirm'?'confirmed':'edited';
 const updated=await db.prepare("UPDATE declaration_field_evidence SET verification_status=?,confirmed_value=?,confirmed_by=?,confirmed_at=?,updated_at=? WHERE id=? AND organization_id=? AND shipment_id=? AND verification_status='pending' AND document_id IS NOT NULL")
  .bind(verificationStatus,confirmedValue,profile.id,now,now,evidenceId,profile.organization_id,shipmentId).run();
 if((updated.meta?.changes??0)!==1)return fail('FIELD_EVIDENCE_NOT_PENDING',409);
 await db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,after_json,request_id) VALUES (?,?,?,?,?,?,?,?)')
  .bind(crypto.randomUUID(),profile.organization_id,profile.id,'update','declaration_field_evidence',evidenceId,JSON.stringify({shipment_id:shipmentId,field_key:evidence.field_key,verification_status:verificationStatus,verification_action:action,confirmed_value:confirmedValue}),request.headers.get('cf-ray')||crypto.randomUUID()).run();
 return json({ok:true,saved:true,evidence:{id:evidenceId,field_key:evidence.field_key,extracted_value:evidence.extracted_value,verification_status:verificationStatus,confirmed_value:confirmedValue,confirmed_by:profile.id,confirmed_at:now}});
};
const DOCUMENT_TYPES=new Set(['OTHER','PROFORMA_INVOICE','COMMERCIAL_INVOICE','PACKING_LIST','BILL_OF_LADING','DELIVERY_ORDER','WAREHOUSE_RECEIPT','IMPORT_LICENSE','CERTIFICATE_OF_ORIGIN','INSPECTION_CERTIFICATE','INSURANCE_POLICY','SATA_PAYMENT_DOC','TECHNICAL_SPEC_CATALOG','POWER_OF_ATTORNEY','CUSTOMS_DECLARATION_PRINT']);
const parseEvidenceId=(pathname:string,shipmentId:string)=>{
 const prefix=BASE+'/'+shipmentId+'/evidence/';
 if(!pathname.startsWith(prefix)||!pathname.endsWith('/verify'))return null;
 const raw=pathname.slice(prefix.length,-'/verify'.length);
 try{const id=decodeURIComponent(raw);return id&&id.length<=128&&!id.includes('/')?id:null}catch{return null}
};
const parseDocumentId=(pathname:string,shipmentId:string)=>{
 const prefix=BASE+'/'+shipmentId+'/documents/';
 if(!pathname.startsWith(prefix))return null;
 const raw=pathname.slice(prefix.length);
 try{const id=decodeURIComponent(raw);return id&&id.length<=128&&!id.includes('/')?id:null}catch{return null}
};
const saveDocumentMetadata=async(db:PreDeclarationD1Database,request:Request,profile:PreDeclarationProfile,shipmentId:string,documentId:string,body:Record<string,unknown>)=>{
 if(!['owner','admin','broker','warehouse'].includes(profile.role))return fail('DOCUMENT_WRITE_FORBIDDEN',403);
 const [canonical,legacy]=await Promise.all([
  db.prepare('SELECT id,document_type,document_number,issue_date,issue_date_shamsi,invoice_amount,invoice_currency FROM shipment_documents WHERE id=? AND shipment_id=? AND organization_id=? AND COALESCE(is_archived,0)=0 LIMIT 1').bind(documentId,shipmentId,profile.organization_id).first<Record<string,unknown>>(),
  db.prepare('SELECT id,document_type,document_number,issue_date,issue_date_shamsi,invoice_amount,currency,status FROM customs_documents WHERE id=? AND shipment_id=? AND organization_id=? AND COALESCE(is_archived,0)=0 LIMIT 1').bind(documentId,shipmentId,profile.organization_id).first<Record<string,unknown>>(),
 ]);
 if(!canonical&&!legacy)return fail('DOCUMENT_NOT_FOUND',404);
 const rawType=normalize(body.documentType,64);
 const documentType=rawType&&DOCUMENT_TYPES.has(rawType.toUpperCase())?rawType.toUpperCase():null;
 if(rawType&&!documentType)return fail('INVALID_DOCUMENT_TYPE',422);
 const documentNumber=normalize(body.documentNumber,160);
 const issueDate=normalize(body.issueDate,40);
 const issueDateShamsi=normalize(body.issueDateShamsi,80);
 const amount=body.invoiceAmount==null||body.invoiceAmount===''?null:parseNumber(body.invoiceAmount);
 if(body.invoiceAmount!=null&&body.invoiceAmount!==''&&amount==null)return fail('INVALID_INVOICE_AMOUNT',422);
 const currency=normalize(body.invoiceCurrency,16);
 const requestedStatus=normalize(body.status,24);
 if(requestedStatus&&!['review','approved','rejected'].includes(requestedStatus))return fail('INVALID_DOCUMENT_STATUS',422);
 const now=new Date().toISOString();
 const statements:PreDeclarationD1Statement[]=[];
 if(canonical){
  statements.push(db.prepare('UPDATE shipment_documents SET document_type=?,document_number=?,issue_date=?,issue_date_shamsi=?,invoice_amount=?,invoice_currency=?,updated_at=? WHERE id=? AND shipment_id=? AND organization_id=?').bind(documentType,documentNumber,issueDate,issueDateShamsi,amount,currency,now,documentId,shipmentId,profile.organization_id));
 }else{
  statements.push(db.prepare('UPDATE customs_documents SET document_type=?,document_number=?,issue_date=?,issue_date_shamsi=?,invoice_amount=?,currency=?,status=COALESCE(?,status),reviewed_at=CASE WHEN ? IN (\'approved\',\'rejected\') THEN ? WHEN ? IS NOT NULL THEN NULL ELSE reviewed_at END,reviewed_by=CASE WHEN ? IN (\'approved\',\'rejected\') THEN ? WHEN ? IS NOT NULL THEN NULL ELSE reviewed_by END,updated_at=? WHERE id=? AND shipment_id=? AND organization_id=?').bind(documentType,documentNumber,issueDate,issueDateShamsi,amount,currency,requestedStatus,requestedStatus,now,requestedStatus,requestedStatus,profile.id,requestedStatus,now,documentId,shipmentId,profile.organization_id));
 }
 statements.push(db.prepare('UPDATE file_manager_files SET document_type=? WHERE organization_id=? AND shipment_id=? AND (shipment_document_id=? OR customs_document_id=?)').bind(documentType||'other',profile.organization_id,shipmentId,documentId,documentId));
 statements.push(db.prepare('INSERT INTO customs_os_audit_events (id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id) VALUES (?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),profile.organization_id,profile.id,'update',canonical?'shipment_document':'customs_document',documentId,JSON.stringify(canonical||legacy),JSON.stringify({document_type:documentType,document_number:documentNumber,issue_date:issueDate,issue_date_shamsi:issueDateShamsi,invoice_amount:amount,invoice_currency:currency,status:requestedStatus}),request.headers.get('cf-ray')||crypto.randomUUID()));
 await db.batch(statements);
 return json({ok:true,saved:true,documentId});
};
export const handlePreDeclarationApi=async(request:Request,db:PreDeclarationD1Database,url:URL,profile:PreDeclarationProfile):Promise<Response>=>{
 if(!profile.is_active||!profile.organization_id||!profile.id||!ROLES.has(profile.role))return fail('FORBIDDEN',403);
 if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
 const shipmentId=parseId(url.pathname);
 if(!shipmentId)return fail('INVALID_SHIPMENT_ID',400);
 try{
  if(request.method==='GET'&&url.pathname===BASE+'/'+shipmentId+'/customs-pre-declaration-review')return await handleCustomsPreDeclarationReview(db,request,profile,shipmentId);
  if(request.method==='GET'){
   const result=await loadStage(db,profile,shipmentId,url.searchParams.get('registrationOrderNo'));
   return result?json({ok:true,...result}):fail('SHIPMENT_NOT_FOUND',404);
  }
  if(request.method==='PATCH'){
   const documentId=parseDocumentId(url.pathname,shipmentId);if(!documentId)return fail('INVALID_DOCUMENT_ID',400);
   const body=await parseBody(request);if(!body)return fail('INVALID_JSON_BODY',400);
   return await saveDocumentMetadata(db,request,profile,shipmentId,documentId,body);
  }
  if(request.method==='POST'){
   if(url.pathname===BASE+'/'+shipmentId+'/customs-pre-declaration-review')return await handleCustomsPreDeclarationReview(db,request,profile,shipmentId);
   if(url.pathname===BASE+'/'+shipmentId+'/registration-order'){
    const body=await parseBody(request);if(!body)return fail('INVALID_JSON_BODY',400);
    return await linkRegistrationOrder(db,request,profile,shipmentId,body);
   }
   const evidenceId=parseEvidenceId(url.pathname,shipmentId);
   if(evidenceId){
    const body=await parseBody(request);if(!body)return fail('INVALID_JSON_BODY',400);
    return await verifyFieldEvidence(db,request,profile,shipmentId,evidenceId,body);
   }
   if(url.pathname.includes('/evidence/'))return fail('FIELD_EVIDENCE_ROUTE_NOT_FOUND',404);
   const body=await parseBody(request);if(!body)return fail('INVALID_JSON_BODY',400);
   if(url.pathname.endsWith('/extractions'))return await saveExtractions(db,profile,shipmentId,body);
   return await saveStage(db,request,profile,shipmentId,body);
  }
  return fail('METHOD_NOT_ALLOWED',405);
 }catch(error){
  console.error('[Pre-declaration D1 API]',error instanceof Error?error.message:String(error));
  return fail('PRE_DECLARATION_API_NOT_READY',503);
 }
};
