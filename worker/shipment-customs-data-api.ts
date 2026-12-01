export interface ShipmentCustomsD1Statement {
  bind(...values: unknown[]): ShipmentCustomsD1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface ShipmentCustomsD1Database {
  prepare(sql: string): ShipmentCustomsD1Statement;
  batch(statements: ShipmentCustomsD1Statement[]): Promise<unknown[]>;
}
export interface ShipmentCustomsProfile {
  id: string;
  organization_id: string;
  role: string;
  client_id: string | null;
  is_active: boolean;
}
type JsonObject = Record<string, unknown>;
interface ShipmentRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  case_id: string | null;
  client_id: string | null;
  registration_order_id: string | null;
  registration_order_no: string | null;
  case_registration_order_no: string | null;
  case_proforma_no: string | null;
  customs_office_id: string | null;
}
interface CustomsDataRow extends Record<string, unknown> {
  shipment_id: string;
  organization_id: string;
  customs_office_id: string | null;
  customs_regime: string | null;
  registration_order_no: string | null;
  registration_order_date_shamsi: string | null;
  net_weight_kg: number | null;
  gross_weight_kg: number | null;
  invoice_amount: number | null;
}
interface RegistrationOrderRow extends Record<string, unknown> {
  id: string;
  order_number: string;
  client_id: string | null;
  case_id: string | null;
  is_closed: number | boolean | null;
  net_weight_kg: number | null;
  gross_weight_kg: number | null;
  value_amount: number | null;
}
const PREFIX = '/api/shipments/';
const READ_ROLES = new Set(['owner','admin','broker','accountant','warehouse','client']);
const WRITE_ROLES = new Set(['owner','admin','broker','warehouse']);
const CUSTOMS_REGIMES = new Set([
  'import_definitive','export_definitive','temporary_export','import_temporary',
  'temporary_processing','re_export','external_transit','internal_transit',
  're_import','cabotage','customs_warehouse','free_zone','other',
]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {'content-type':'application/json; charset=utf-8','cache-control':'no-store, private',
    'x-content-type-options':'nosniff','referrer-policy':'same-origin'},
});
const fail = (error:string,status:number,details:Record<string,unknown>={}) => json({ok:false,error,...details},status);
const sameOrigin = (request:Request,url:URL) => {
  const origin=request.headers.get('origin');
  return (!origin || origin===url.origin) && request.headers.get('sec-fetch-site')!=='cross-site';
};
const objectBody = async (request:Request):Promise<JsonObject|Response> => {
  try {
    const raw=await request.text();
    if(new TextEncoder().encode(raw).byteLength>48*1024)return fail('REQUEST_TOO_LARGE',413);
    const parsed:unknown=JSON.parse(raw);
    return parsed && typeof parsed==='object' && !Array.isArray(parsed)
      ? parsed as JsonObject : fail('INVALID_REQUEST',400);
  } catch { return fail('INVALID_REQUEST',400); }
};
const textValue = (value:unknown,max=500):string|null => {
  if(typeof value!=='string')return null;
  const text=value.trim();
  return text?text.slice(0,max):null;
};
const numericValue = (value:unknown,field:string,allowZero=true):number|null|Response => {
  if(value===null || value==='' || value===undefined)return null;
  const n=typeof value==='number'?value:Number(String(value).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,]/g,''));
  if(!Number.isFinite(n)||(allowZero?n<0:n<=0))return fail('INVALID_'+field.toUpperCase(),400);
  return n;
};
const parseRoute = (pathname:string):string|Response => {
  if(!pathname.startsWith(PREFIX))return fail('NOT_FOUND',404);
  const rest=pathname.slice(PREFIX.length);
  const match=rest.match(/^([^/]+)\/customs-data$/);
  if(!match)return fail('NOT_FOUND',404);
  try{
    const id=decodeURIComponent(match[1]);
    return id&&id.length<=128&&!id.includes('/')?id:fail('INVALID_SHIPMENT_ID',400);
  }catch{return fail('INVALID_SHIPMENT_ID',400);}
};
const readShipment = (db:ShipmentCustomsD1Database,id:string,org:string) => db.prepare(
  'SELECT s.id,s.organization_id,s.case_id,s.client_id,s.registration_order_id,s.customs_office_id,'+
  's.net_weight_kg,s.gross_weight_kg,s.cargo_count,s.cargo_count_unit,s.bill_of_lading_no,'+
  'c.registration_order_no AS case_registration_order_no,c.customs_regime AS case_customs_regime '+
  'FROM shipments s LEFT JOIN cases c ON c.id=s.case_id AND c.organization_id=s.organization_id '+
  'WHERE s.id=? AND s.organization_id=? LIMIT 1',
).bind(id,org).first<ShipmentRow>();
const readCustomsData = (db:ShipmentCustomsD1Database,id:string,org:string) => db.prepare(
  'SELECT * FROM shipment_customs_data WHERE shipment_id=? AND organization_id=? LIMIT 1',
).bind(id,org).first<CustomsDataRow>();
const orderSelect = 'SELECT id,organization_id,order_number,order_date,currency,bank_name,bank_branch,'+
  'bank_branch_code,payment_instrument_code,net_weight_kg,gross_weight_kg,value_amount,client_id,case_id,is_closed '+
  'FROM registration_orders WHERE organization_id=?';
const findOrder = (db:ShipmentCustomsD1Database,org:string,id:string|null,number:string|null) => {
  if(id)return db.prepare(orderSelect+' AND id=? LIMIT 1').bind(org,id).first<RegistrationOrderRow>();
  if(number)return db.prepare(orderSelect+' AND lower(trim(order_number))=lower(trim(?)) ORDER BY created_at DESC,id LIMIT 2')
    .bind(org,number).all<RegistrationOrderRow>();
  return Promise.resolve(null);
};
const readContext = async(db:ShipmentCustomsD1Database,shipment:ShipmentRow,org:string,data:CustomsDataRow|null) => {
  const orderId=shipment.registration_order_id;
  const orderNumber=data?.registration_order_no||shipment.registration_order_no||shipment.case_registration_order_no||null;
  let registrationOrder:RegistrationOrderRow|null=null;
  if(orderId)registrationOrder=await findOrder(db,org,orderId,null) as RegistrationOrderRow|null;
  if(!registrationOrder&&orderNumber){
    const rows=await findOrder(db,org,null,orderNumber) as {results:RegistrationOrderRow[]}|null;
    registrationOrder=rows?.results?.[0]||null;
  }
  const [offices,orders]=await Promise.all([
    db.prepare('SELECT id,code,name,city,is_active FROM customs_offices WHERE COALESCE(is_active,1)=1 AND (organization_id=? OR organization_id IS NULL) ORDER BY name,id').bind(org)
      .all<Record<string,unknown>>(),
    db.prepare(orderSelect+' AND (client_id=? OR client_id IS NULL) ORDER BY created_at DESC,id DESC LIMIT 100')
      .bind(org,shipment.client_id).all<RegistrationOrderRow>(),
  ]);
  return {
    customsData:data,
    customsOfficeId:data?.customs_office_id||shipment.customs_office_id||null,
    customsRegime:data?.customs_regime||shipment.case_customs_regime||null,
    registrationOrder,
    registrationOrders:orders.results,
    customsOffices:offices.results,
  };
};
const auditStatement=(db:ShipmentCustomsD1Database,profile:ShipmentCustomsProfile,shipmentId:string,
  before:unknown,after:unknown,requestId:string) => db.prepare(
    'INSERT INTO customs_os_audit_events '+
    '(id,organization_id,actor_user_id,action,entity_type,entity_id,before_json,after_json,request_id) '+
    'VALUES (?,?,?,?,?,?,?,?,?)',
  ).bind(crypto.randomUUID(),profile.organization_id,profile.id,'update','shipment_customs_data',
    shipmentId,JSON.stringify(before),JSON.stringify(after),requestId);
export const handleShipmentCustomsDataApi = async (
  request:Request,db:ShipmentCustomsD1Database,url:URL,profile:ShipmentCustomsProfile,
):Promise<Response> => {
  if(!profile.is_active||!profile.id||!profile.organization_id||!READ_ROLES.has(profile.role))return fail('FORBIDDEN',403);
  if(!sameOrigin(request,url))return fail('ORIGIN_FORBIDDEN',403);
  const shipmentId=parseRoute(url.pathname);
  if(shipmentId instanceof Response)return shipmentId;
  if(!['GET','PUT'].includes(request.method))return fail('METHOD_NOT_ALLOWED',405,{allowed:['GET','PUT']});
  if(request.method==='PUT'&&!WRITE_ROLES.has(profile.role))return fail('FORBIDDEN',403);
  try{
    const shipment=await readShipment(db,shipmentId,profile.organization_id);
    if(!shipment)return fail('SHIPMENT_NOT_FOUND',404);
    if(profile.role==='client'&&(!profile.client_id||profile.client_id!==shipment.client_id))return fail('FORBIDDEN',403);
    const current=await readCustomsData(db,shipmentId,profile.organization_id);
    if(request.method==='GET'){
      const context=await readContext(db,shipment,profile.organization_id,current);
      return json({ok:true,shipment, ...context});
    }
    const body=await objectBody(request);
    if(body instanceof Response)return body;

    const officeId=textValue(body.customsOfficeId,128);
    if(!officeId)return fail('CUSTOMS_OFFICE_REQUIRED',400);
    const office=await db.prepare(
      'SELECT id FROM customs_offices WHERE id=? AND COALESCE(is_active,1)=1 AND (organization_id=? OR organization_id IS NULL) LIMIT 1',
    ).bind(officeId,profile.organization_id).first<{id:string}>();
    if(!office)return fail('CUSTOMS_OFFICE_NOT_FOUND',404);
    const regime=textValue(body.customsRegime,50);
    if(!regime||!CUSTOMS_REGIMES.has(regime))return fail('CUSTOMS_REGIME_REQUIRED',400);

    const previousOrderId=shipment.registration_order_id;
    const requestedOrderId=Object.prototype.hasOwnProperty.call(body,'registrationOrderId')
      ? textValue(body.registrationOrderId,128) : previousOrderId;
    const requestedOrderNo=textValue(body.registrationOrderNo,100);
    const orderResult=await findOrder(db,profile.organization_id,requestedOrderId,requestedOrderId?null:requestedOrderNo);
    let order:RegistrationOrderRow|null=null;
    if(requestedOrderId)order=orderResult as RegistrationOrderRow|null;
    else if(requestedOrderNo){
      const rows=orderResult as {results:RegistrationOrderRow[]}|null;
      if((rows?.results.length||0)>1)return fail('REGISTRATION_ORDER_AMBIGUOUS',409);
      order=rows?.results?.[0]||null;
    }
    if((requestedOrderId||requestedOrderNo)&&!order)return fail('REGISTRATION_ORDER_NOT_FOUND',404);
    const linkedBefore=Boolean(previousOrderId&&order?.id===previousOrderId);
    if(order?.is_closed&&!linkedBefore)return fail('REGISTRATION_ORDER_CLOSED',409);
    if(order?.client_id&&shipment.client_id&&order.client_id!==shipment.client_id)return fail('REGISTRATION_ORDER_CLIENT_MISMATCH',409);
    if(order?.case_id&&shipment.case_id&&order.case_id!==shipment.case_id)return fail('REGISTRATION_ORDER_CASE_MISMATCH',409);

    const getValue=(key:string,oldKey:string)=>Object.prototype.hasOwnProperty.call(body,key)?body[key]:current?.[oldKey];
    const vesselType=textValue(getValue('vesselType','vessel_type'),40);
    const regDate=textValue(getValue('registrationOrderDateShamsi','registration_order_date_shamsi'),24);
    const proformaNo=textValue(getValue('proformaNo','proforma_no'),120);
    const invoiceNo=textValue(getValue('invoiceNo','invoice_no'),120);
    const proformaDate=textValue(getValue('proformaDate','proforma_date'),32);
    const invoiceDate=textValue(getValue('invoiceDate','invoice_date'),32);
    const packageCount=numericValue(getValue('packageCount','package_count'),'PACKAGE_COUNT');
    const warehouseReceiptNo=textValue(getValue('warehouseReceiptNo','warehouse_receipt_no'),120);
    const warehouseReceiptDate=textValue(getValue('warehouseReceiptDateShamsi','warehouse_receipt_date_shamsi'),24);
    const cargoDescription=textValue(getValue('cargoDescription','cargo_description'),2000);
    const originCountry=textValue(getValue('originCountry','origin_country'),100);
    const transactionCountry=textValue(getValue('transactionCountry','transaction_country'),100);
    const deliveryTerm=textValue(getValue('deliveryTerm','delivery_term'),120);
    const invoiceAmount=numericValue(getValue('invoiceAmount','invoice_amount'),'INVOICE_AMOUNT');
    const invoiceCurrency=textValue(getValue('invoiceCurrency','invoice_currency'),12);
    const dutyRate=numericValue(getValue('dutyRate','duty_rate'),'DUTY_RATE');
    const tariffCode=textValue(getValue('tariffCode','tariff_code'),40);
    const netWeight=numericValue(getValue('netWeightKg','net_weight_kg'),'NET_WEIGHT_KG');
    const grossWeight=numericValue(getValue('grossWeightKg','gross_weight_kg'),'GROSS_WEIGHT_KG');
    const insurance=numericValue(getValue('insuranceIrr','insurance_irr'),'INSURANCE_IRR');
    const billOfLading=textValue(getValue('billOfLading','bill_of_lading'),100);
    const sataCode=textValue(getValue('sataCode','sata_code'),100);
    const requiredDocuments=textValue(getValue('requiredDocuments','required_documents'),4000);
    const sourceMethod=textValue(body.sourceMethod,32)||current?.source_method||'manual';
    const sourceText=textValue(body.sourceText,12000)??current?.source_text??null;
    const numericFields=[packageCount,invoiceAmount,dutyRate,netWeight,grossWeight,insurance];
    if(numericFields.some(value=>value instanceof Response))return numericFields.find(value=>value instanceof Response) as Response;
    if(packageCount!==null&&!Number.isSafeInteger(packageCount))return fail('INVALID_PACKAGE_COUNT',400);
    if(netWeight!==null&&grossWeight!==null&&grossWeight<netWeight)return fail('GROSS_WEIGHT_BELOW_NET_WEIGHT',400);
    if(sourceMethod!=='manual'&&sourceMethod!=='smart-paste')return fail('INVALID_SOURCE_METHOD',400);

    if(order){
      const capacity=await db.prepare(
        'SELECT COALESCE(SUM(COALESCE(s.net_weight_kg,0)),0) AS used_net,'+
        'COALESCE(SUM(COALESCE(s.gross_weight_kg,0)),0) AS used_gross,'+
        'COALESCE(SUM(COALESCE(sc.invoice_amount,0)),0) AS used_value '+
        'FROM shipments s LEFT JOIN shipment_customs_data sc ON sc.shipment_id=s.id AND sc.organization_id=s.organization_id '+
        'WHERE s.organization_id=? AND s.id<>? AND (s.registration_order_id=? OR sc.registration_order_no=?)',
      ).bind(profile.organization_id,shipmentId,order.id,order.order_number).first<{
        used_net:number;used_gross:number;used_value:number;
      }>();
      if(order.net_weight_kg!==null&&netWeight!==null&&Number(capacity?.used_net||0)+netWeight>Number(order.net_weight_kg))
        return fail('REGISTRATION_ORDER_NET_WEIGHT_EXCEEDED',409);
      if(order.gross_weight_kg!==null&&grossWeight!==null&&Number(capacity?.used_gross||0)+grossWeight>Number(order.gross_weight_kg))
        return fail('REGISTRATION_ORDER_GROSS_WEIGHT_EXCEEDED',409);
      if(order.value_amount!==null&&invoiceAmount!==null&&Number(capacity?.used_value||0)+invoiceAmount>Number(order.value_amount))
        return fail('REGISTRATION_ORDER_VALUE_EXCEEDED',409);
    }

    const orderNo=order?.order_number||requestedOrderNo||textValue(getValue('registrationOrderNo','registration_order_no'),100);
    const bankName=order?.bank_name??textValue(getValue('bankName','bank_name'),160);
    const bankBranch=order?.bank_branch??textValue(getValue('bankBranch','bank_branch'),160);
    const bankBranchCode=order?.bank_branch_code??textValue(getValue('bankBranchCode','bank_branch_code'),40);
    const lcNumber=order?.payment_instrument_code??textValue(getValue('lcNumber','lc_number'),120);
    const now=new Date().toISOString();
    const after={
      customs_office_id:officeId,customs_regime:regime,vessel_type:vesselType,
      registration_order_no:orderNo,registration_order_date_shamsi:regDate,proforma_no:proformaNo,invoice_no:invoiceNo,
      proforma_date:proformaDate,invoice_date:invoiceDate,
      package_count:packageCount,warehouse_receipt_no:warehouseReceiptNo,
      warehouse_receipt_date_shamsi:warehouseReceiptDate,cargo_description:cargoDescription,
      origin_country:originCountry,transaction_country:transactionCountry,delivery_term:deliveryTerm,
      invoice_amount:invoiceAmount,invoice_currency:invoiceCurrency,bank_name:bankName,
      bank_branch:bankBranch,bank_branch_code:bankBranchCode,lc_number:lcNumber,
      duty_rate:dutyRate,tariff_code:tariffCode,net_weight_kg:netWeight,
      gross_weight_kg:grossWeight,bill_of_lading:billOfLading,insurance_irr:insurance,
      required_documents:requiredDocuments,sata_code:sataCode,source_method:sourceMethod,source_text:sourceText,
    };
    const statements:ShipmentCustomsD1Statement[]=[
      db.prepare(
        'INSERT INTO shipment_customs_data '+
        '(shipment_id,organization_id,customs_office_id,customs_regime,vessel_type,registration_order_no,'+
        'registration_order_date_shamsi,proforma_no,invoice_no,proforma_date,invoice_date,package_count,warehouse_receipt_no,warehouse_receipt_date_shamsi,'+
        'cargo_description,origin_country,transaction_country,delivery_term,invoice_amount,invoice_currency,'+
        'bank_name,bank_branch,bank_branch_code,lc_number,duty_rate,tariff_code,net_weight_kg,gross_weight_kg,'+
        'bill_of_lading,insurance_irr,required_documents,sata_code,source_method,source_text,created_by,created_at,updated_at) '+
        'VALUES (' + Array(37).fill('?').join(',') + ') '+
        'ON CONFLICT(shipment_id) DO UPDATE SET organization_id=excluded.organization_id,'+
        'customs_office_id=excluded.customs_office_id,customs_regime=excluded.customs_regime,'+
        'vessel_type=excluded.vessel_type,registration_order_no=excluded.registration_order_no,'+
        'registration_order_date_shamsi=excluded.registration_order_date_shamsi,proforma_no=excluded.proforma_no,'+
        'invoice_no=excluded.invoice_no,proforma_date=excluded.proforma_date,invoice_date=excluded.invoice_date,package_count=excluded.package_count,'+
        'warehouse_receipt_no=excluded.warehouse_receipt_no,warehouse_receipt_date_shamsi=excluded.warehouse_receipt_date_shamsi,'+
        'cargo_description=excluded.cargo_description,origin_country=excluded.origin_country,'+
        'transaction_country=excluded.transaction_country,delivery_term=excluded.delivery_term,'+
        'invoice_amount=excluded.invoice_amount,invoice_currency=excluded.invoice_currency,'+
        'bank_name=excluded.bank_name,bank_branch=excluded.bank_branch,bank_branch_code=excluded.bank_branch_code,'+
        'lc_number=excluded.lc_number,duty_rate=excluded.duty_rate,tariff_code=excluded.tariff_code,'+
        'net_weight_kg=excluded.net_weight_kg,gross_weight_kg=excluded.gross_weight_kg,'+
        'bill_of_lading=excluded.bill_of_lading,insurance_irr=excluded.insurance_irr,'+
        'required_documents=excluded.required_documents,sata_code=excluded.sata_code,'+
        'source_method=excluded.source_method,source_text=excluded.source_text,updated_at=excluded.updated_at',
      ) .bind(shipmentId,profile.organization_id,officeId,regime,vesselType,orderNo,regDate,proformaNo,invoiceNo,proformaDate,invoiceDate,packageCount,
        warehouseReceiptNo,warehouseReceiptDate,cargoDescription,originCountry,transactionCountry,deliveryTerm,
        invoiceAmount,invoiceCurrency,bankName,bankBranch,bankBranchCode,lcNumber,dutyRate,tariffCode,netWeight,
        grossWeight,billOfLading,insurance,requiredDocuments,sataCode,sourceMethod,sourceText,profile.id,
        current?.created_at||now,now),
      db.prepare(
        'UPDATE shipments SET registration_order_id=?,customs_office_id=?,net_weight_kg=?,gross_weight_kg=?,updated_at=? '+
        'WHERE id=? AND organization_id=?',
      ).bind(order?.id||null,officeId,netWeight,grossWeight,now,shipmentId,profile.organization_id),
    ];
    if(shipment.case_id)statements.push(db.prepare(
      'UPDATE cases SET customs_office_id=?,customs_regime=?,warehouse_receipt_no=?,warehouse_receipt_date=?,proforma_no=?,updated_at=? '+
      'WHERE id=? AND organization_id=?',
    ).bind(officeId,regime,warehouseReceiptNo,warehouseReceiptDate,proformaNo,now,shipment.case_id,profile.organization_id));
    statements.push(auditStatement(db,profile,shipmentId,current||null,after,request.headers.get('cf-ray')||crypto.randomUUID()));
    await db.batch(statements);

    const updatedShipment=await readShipment(db,shipmentId,profile.organization_id);
    const updatedData=await readCustomsData(db,shipmentId,profile.organization_id);
    if(!updatedShipment||!updatedData)return fail('CUSTOMS_DATA_WRITE_NOT_CONFIRMED',500);
    return json({ok:true,shipment:updatedShipment,...await readContext(db,updatedShipment,profile.organization_id,updatedData)});
  }catch(error){
    const reason=error instanceof Error?error.message:'';
    if(reason.includes('UNIQUE constraint failed'))return fail('REGISTRATION_ORDER_CONFLICT',409);
    return fail('CUSTOMS_DATA_API_NOT_READY',503);
  }
};
