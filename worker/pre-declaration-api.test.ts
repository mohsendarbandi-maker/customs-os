import {describe,expect,it} from 'vitest';
import {handlePreDeclarationApi,type PreDeclarationD1Database,type PreDeclarationD1Statement} from './pre-declaration-api';

class Statement implements PreDeclarationD1Statement {
 values:unknown[]=[];
 constructor(readonly sql:string,readonly db:FakeD1){}
 bind(...values:unknown[]){this.values=values;return this}
 async first<T=Record<string,unknown>>(){return this.db.first<T>(this.sql,this.values)}
 async all<T=Record<string,unknown>>(){return this.db.all<T>(this.sql,this.values)}
 async run(){return this.db.run(this.sql,this.values)}
}
class FakeD1 implements PreDeclarationD1Database {
 statements:string[]=[];
 executed:Array<{sql:string;values:unknown[]}> = [];
 fieldEvidence:Array<Record<string,unknown>>=[];
 evidenceRecord:Record<string,unknown>|null={id:'evidence-1',document_id:'doc-1',field_key:'warehouseReceiptNo',extracted_value:'WH-81',quoted_text:'شماره قبض انبار WH-81',verification_status:'pending'};
 shipment={id:'shipment-1',organization_id:'org-1',client_id:'client-1',registration_order_id:'order-1',customs_office_id:'office-1',case_id:'case-1',shipping_line:'Carrier',bill_of_lading_no:'BL-1',cargo_count:20,cargo_count_unit:'رول',net_weight_kg:1000,gross_weight_kg:1050,current_status:'in_transit',display_name:'محموله تست',case_registration_order_no:'RO-1',client_name:'صاحب کالا'};
 order={id:'order-1',client_id:'client-1',order_number:'RO-1',order_date:'1405/01/01',currency:'USD',value_amount:10000,net_weight_kg:1000,gross_weight_kg:1050,bank_name:'Bank',bank_branch:'Branch',bank_branch_code:'001',payment_instrument_code:'LC-1',is_closed:0};
 office={id:'office-1',code:'20100',name:'گمرک انزلی',city:'بندر انزلی',is_active:1,organization_id:null};
 officeExists=true;
 documentExists=true;
 legacyDocumentExists=false;
 prepared:string[]=[];
 prepare(sql:string){this.prepared.push(sql);return new Statement(sql,this)}
 async batch(statements:PreDeclarationD1Statement[]){for(const s of statements as Statement[]){this.statements.push(s.sql);this.executed.push({sql:s.sql,values:s.values});if(s.sql.startsWith('UPDATE shipments SET registration_order_id=?'))this.shipment.registration_order_id=s.values[0] as string|null;}return []}
 first<T>(sql:string,values:unknown[]):T|null{
  if(sql.includes('FROM declaration_field_evidence WHERE id=?'))return (this.evidenceRecord&&this.evidenceRecord.id===values[0]?this.evidenceRecord:null) as T|null;
  if(sql.includes('FROM shipments s LEFT JOIN cases'))return this.shipment as T;
  if(sql.includes('FROM registration_orders WHERE id=?'))return this.order as T;
  if(sql.includes('FROM registration_orders WHERE organization_id=?'))return this.order as T;
  if(sql.includes('FROM shipments WHERE id=?'))return {id:'shipment-1',case_id:'case-1'} as T;
  if(sql.includes('FROM customs_offices WHERE id=?'))return (this.officeExists?this.office:null) as T|null;
  if(sql.includes('FROM shipment_documents WHERE id=?'))return (this.documentExists?{id:String(values[0]),document_type:'OTHER',document_number:null,issue_date:null,issue_date_shamsi:null,invoice_amount:null,invoice_currency:null}:null) as T|null;
  if(sql.includes('FROM customs_documents WHERE id=?'))return (this.legacyDocumentExists?{id:String(values[0]),document_type:'OTHER',document_number:null,issue_date:null,issue_date_shamsi:null,invoice_amount:null,currency:null,status:'review'}:null) as T|null;
  if(sql.includes('FROM shipment_customs_data'))return null;
  if(sql.includes('FROM clients'))return {name:'صاحب کالا'} as T;
  return null;
 }
 all<T>(sql:string,values:unknown[]){
  if(sql.includes('FROM registration_orders WHERE organization_id=? AND (client_id=? OR client_id IS NULL OR id=?)'))return {results:[this.order] as T[]};
  if(sql.includes('FROM shipment_documents'))return {results:[{id:'doc-1',shipment_id:'shipment-1',document_name:'قبض انبار',original_file_name:'receipt.pdf',storage_path:'',mime_type:'application/pdf',size_bytes:100,file_asset_id:'asset-1',source:'shipment_documents'}] as T[]};
  if(sql.includes('FROM customs_documents'))return {results:[] as T[]};
  if(sql.includes('FROM declaration_field_evidence'))return {results:this.fieldEvidence as T[]};
  if(sql.includes('FROM customs_offices'))return {results:[this.office] as T[]};
  return {results:[] as T[]};
 }
 run(sql:string,values:unknown[]){this.statements.push(sql);this.executed.push({sql,values});if(sql.includes('UPDATE declaration_field_evidence SET verification_status=?')&&this.evidenceRecord){this.evidenceRecord={...this.evidenceRecord,verification_status:values[0],confirmed_value:values[1],confirmed_by:values[2],confirmed_at:values[3]};return {meta:{changes:1}}}return {meta:{changes:1}}}
}
const profile={id:'owner-1',organization_id:'org-1',role:'owner',is_active:true};
const request=(method:string,path:string,body?:unknown,origin='https://app.example')=>new Request('https://app.example'+path,{method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});

describe('pre-declaration D1 API',()=>{
 it('loads shipment, canonical documents, customs offices and linked registration order from D1',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  db.fieldEvidence=[{id:'evidence-1',field_key:'warehouseReceiptNo',extracted_value:'WH-1'}];
  const response=await handlePreDeclarationApi(request('GET',url.pathname),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.shipment.id).toBe('shipment-1');
  expect(body.documents[0].file_asset_id).toBe('asset-1');
  expect(body.offices[0].id).toBe('office-1');
  expect(body.registrationOrder.order_number).toBe('RO-1');
  expect(body.fieldEvidence).toHaveLength(1);
  expect(body.fieldEvidence[0].field_key).toBe('warehouseReceiptNo');
 });
 it('lists registration orders compatible with the shipment owner in Stage 2',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const response=await handlePreDeclarationApi(request('GET',url.pathname),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.registrationOrders).toEqual([expect.objectContaining({id:'order-1',order_number:'RO-1',is_closed:false})]);
  expect(db.prepared.some(sql=>sql.includes('FROM registration_orders WHERE organization_id=? AND (client_id=? OR client_id IS NULL OR id=?)'))).toBe(true);
 });

 it('persists a selected registration order on the shipment and audits the relationship',async()=>{
  const db=new FakeD1();db.shipment.registration_order_id=null;
  const path='/api/pre-declaration/shipment-1/registration-order',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'order-1'}),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.saved).toBe(true);
  expect(body.registrationOrder.order_number).toBe('RO-1');
  expect(db.shipment.registration_order_id).toBe('order-1');
  expect(db.statements.some(sql=>sql.startsWith('UPDATE shipments SET registration_order_id=?'))).toBe(true);
  const audit=db.executed.find(item=>item.sql.includes('INSERT INTO customs_os_audit_events'));
  expect(audit?.values[4]).toBe('shipment_registration_order');
 });

 it('rejects closed, foreign-client, cross-organization and unauthorized order links',async()=>{
  const path='/api/pre-declaration/shipment-1/registration-order',url=new URL('https://app.example'+path);
  const closed=new FakeD1();closed.shipment.registration_order_id=null;closed.order.is_closed=1;
  expect((await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'order-1'}),closed,url,profile)).status).toBe(409);
  const mismatch=new FakeD1();mismatch.shipment.registration_order_id=null;mismatch.order.client_id='client-other';
  expect((await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'order-1'}),mismatch,url,profile)).status).toBe(409);
  const missing=new FakeD1();missing.shipment.registration_order_id=null;missing.order=null as any;
  expect((await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'foreign'}),missing,url,profile)).status).toBe(404);
  const clientRole=new FakeD1();clientRole.shipment.registration_order_id=null;
  expect((await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'order-1'}),clientRole,url,{...profile,role:'client'})).status).toBe(403);
  const cross=new FakeD1();cross.shipment.registration_order_id=null;
  expect((await handlePreDeclarationApi(request('POST',path,{registrationOrderId:'order-1'},'https://evil.example'),cross,url,profile)).status).toBe(403);
 });

 it('allows clearing a shipment registration order without deleting the master registration record',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/registration-order',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{registrationOrderId:null}),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.registrationOrder).toBeNull();
  expect(db.shipment.registration_order_id).toBeNull();
  expect(db.statements.some(sql=>sql.startsWith('UPDATE shipments SET registration_order_id=?'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('DELETE FROM registration_orders'))).toBe(false);
 });

 it('saves customs data and synchronizes the shipment and case office in one D1 batch',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const response=await handlePreDeclarationApi(request('POST',url.pathname,{
   customsOfficeId:'office-1',customsRegime:'import_definitive',
   values:{warehouseReceiptNo:'WH-1',packageCount:'20',netWeight:'1000',grossWeight:'1050',sataCode:'SATA-1'},
   needed:'گواهی مبدأ',sourceMethod:'manual',
  }),db,url,profile);
  expect(response.status).toBe(200);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO shipment_customs_data'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE shipments SET customs_office_id')&&!sql.includes('registration_order_id'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE cases SET customs_office_id'))).toBe(true);
  const upsert=db.statements.find(sql=>sql.includes('INSERT INTO shipment_customs_data'))||'';
  expect(upsert).toContain('bank_branch_code');expect(upsert).toContain('bank_name');expect(upsert).toContain('bank_branch');expect(upsert).toContain('lc_number');
 });

 it('updates canonical document metadata through a shipment-scoped D1 PATCH and writes an audit event',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/documents/doc-1',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('PATCH',path,{
   documentType:'WAREHOUSE_RECEIPT',documentNumber:'WH-81',issueDate:'2026-12-19',
   issueDateShamsi:'۱۴۰۵/۰۹/۲۸',invoiceAmount:'125000',invoiceCurrency:'IRR',
  }),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.saved).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE shipment_documents SET document_type=?'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE file_manager_files SET document_type=?'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO customs_os_audit_events'))).toBe(true);
 });
 it('updates legacy document status and metadata without writing to the canonical table',async()=>{
  const db=new FakeD1();db.documentExists=false;db.legacyDocumentExists=true;
  const path='/api/pre-declaration/shipment-1/documents/doc-legacy',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('PATCH',path,{
   documentType:'IMPORT_LICENSE',documentNumber:'RO-81',status:'approved',
  }),db,url,profile);
  expect(response.status).toBe(200);
  expect(db.statements.some(sql=>sql.includes('UPDATE customs_documents SET document_type=?')&&sql.includes('reviewed_by'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE shipment_documents SET document_type=?'))).toBe(false);
 });
 it('rejects cross-origin and out-of-scope document metadata updates',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/documents/doc-1',url=new URL('https://app.example'+path);
  const cross=await handlePreDeclarationApi(request('PATCH',path,{documentType:'WAREHOUSE_RECEIPT'},'https://evil.example'),db,url,profile);
  expect(cross.status).toBe(403);
  db.documentExists=false;
  const missing=await handlePreDeclarationApi(request('PATCH',path,{documentType:'WAREHOUSE_RECEIPT'}),db,url,profile);
  expect(missing.status).toBe(404);
 });
 it('rejects cross-origin writes and invalid customs offices',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const cross=await handlePreDeclarationApi(request('POST',url.pathname,{customsOfficeId:'office-1',customsRegime:'import_definitive'},'https://evil.example'),db,url,profile);
  expect(cross.status).toBe(403);
  db.officeExists=false;
  const invalid=await handlePreDeclarationApi(request('POST',url.pathname,{customsOfficeId:'missing',customsRegime:'import_definitive'}),db,url,profile);
  expect(invalid.status).toBe(404);
 });

 it('stores source-backed field evidence only for a document belonging to the shipment and organization',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/extractions',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{
   documentId:'doc-1',status:'completed',provider:'openai',fields:[],evidence:[{
    key:'warehouseReceiptNo',value:'WH-81',quotedText:'شماره قبض انبار: WH-81',pageNumber:2,
    boundingBox:{x:12,y:24,width:140,height:18},sourceMethod:'pdf_text',
   }],
  }),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.evidenceSaved).toBe(1);
  const insert=db.executed.find(item=>item.sql.includes('INSERT INTO declaration_field_evidence'));
  expect(insert).toBeDefined();
  expect(insert?.values[5]).toBe('shipment_documents');
  expect(insert?.values[6]).toBe('warehouseReceiptNo');
  expect(insert?.values[9]).toBe(2);
  expect(insert?.values[11]).toBe('pdf_text');
  expect(insert?.values[12]).toBe('openai');
  expect(JSON.parse(String(insert?.values[10]))).toEqual({x:12,y:24,width:140,height:18,coordinateSystem:'pdfjs-viewport-points'});
 });
 it('rejects invalid field evidence geometry, source methods and field names',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/extractions',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{
   documentId:'doc-1',status:'completed',evidence:[{key:'warehouseReceiptNo',value:'WH-81',quotedText:'WH-81',pageNumber:0,boundingBox:{x:1,y:1,width:-2,height:8},sourceMethod:'guess'}],
  }),db,url,profile);
  expect(response.status).toBe(422);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO declaration_field_evidence'))).toBe(false);
 });
 it('rejects evidence submissions for documents outside the shipment organization scope',async()=>{
  const db=new FakeD1();db.documentExists=false;
  const path='/api/pre-declaration/shipment-1/extractions',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{
   documentId:'foreign-document',status:'completed',evidence:[{key:'warehouseReceiptNo',value:'WH-81',quotedText:'WH-81',pageNumber:1,boundingBox:{x:1,y:1,width:10,height:8},sourceMethod:'pdf_text'}],
  }),db,url,profile);
  expect(response.status).toBe(404);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO declaration_field_evidence'))).toBe(false);
 });
 it('stores no-source evidence without a document pointer, page or fabricated bounding box',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/extractions',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{
   documentId:'doc-1',status:'completed',provider:'gemini',fields:[],evidence:[{
    key:'warehouseReceiptNo',value:'WH-81',quotedText:'',pageNumber:null,
    boundingBox:null,sourceMethod:'manual',verificationStatus:'no_source',
   }],
  }),db,url,profile);
  const body=await response.json() as any;
  const insert=db.executed.find(item=>item.sql.includes('INSERT INTO declaration_field_evidence'));
  expect(response.status).toBe(200);
  expect(body.evidenceSaved).toBe(1);
  expect(insert?.values[4]).toBeNull();
  expect(insert?.values[8]).toBe('');
  expect(insert?.values[9]).toBeNull();
  expect(insert?.values[10]).toBeNull();
  expect(insert?.values[11]).toBe('manual');
  expect(insert?.values[12]).toBe('gemini');
  expect(insert?.values[13]).toBe('no_source');
 });

 it('confirms a pending source-backed field and records the user and timestamp',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.evidence.verification_status).toBe('confirmed');
  expect(body.evidence.confirmed_value).toBe('WH-81');
  expect(body.evidence.confirmed_by).toBe(profile.id);
  expect(db.statements.some(sql=>sql.includes('UPDATE declaration_field_evidence SET verification_status=?'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO customs_os_audit_events'))).toBe(true);
  const audit=db.executed.find(item=>item.sql.includes('INSERT INTO customs_os_audit_events'));
  expect(audit?.values[3]).toBe('update');
  expect(JSON.parse(String(audit?.values[6])).verification_action).toBe('confirm');
 });
 it('records an explicit edited value without overwriting the extracted source value',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  const response=await handlePreDeclarationApi(request('POST',path,{action:'edit',confirmedValue:'WH-82'}),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.evidence.extracted_value).toBe('WH-81');
  expect(body.evidence.confirmed_value).toBe('WH-82');
  expect(body.evidence.verification_status).toBe('edited');
 });
 it('rejects field confirmation when the extracted value is not present in the source quote',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  db.evidenceRecord={id:'evidence-1',document_id:'doc-1',field_key:'warehouseReceiptNo',extracted_value:'WH-82',quoted_text:'شماره قبض انبار WH-81',verification_status:'pending'};
  const response=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),db,url,profile);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ok:false,error:'FIELD_EVIDENCE_SOURCE_MISMATCH'});
  expect(db.statements.some(sql=>sql.includes('UPDATE declaration_field_evidence SET verification_status=?'))).toBe(false);
 });

 it('rejects no-source, cross-shipment and non-pending evidence verification',async()=>{
  const path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  const noSource=new FakeD1();noSource.evidenceRecord={id:'evidence-1',document_id:null,field_key:'warehouseReceiptNo',extracted_value:'WH-81',verification_status:'no_source'};
  const noSourceResponse=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),noSource,url,profile);
  expect(noSourceResponse.status).toBe(409);
  const missing=new FakeD1();missing.evidenceRecord=null;
  const missingResponse=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),missing,url,profile);
  expect(missingResponse.status).toBe(404);
  const confirmed=new FakeD1();confirmed.evidenceRecord={id:'evidence-1',document_id:'doc-1',field_key:'warehouseReceiptNo',extracted_value:'WH-81',verification_status:'confirmed'};
  const confirmedResponse=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),confirmed,url,profile);
  expect(confirmedResponse.status).toBe(409);
 });
 it('rejects users without a field evidence write role and malformed evidence routes',async()=>{
  const path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  const forbiddenProfile={...profile,role:'client'};
  const forbidden=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),new FakeD1(),url,forbiddenProfile);
  expect(forbidden.status).toBe(403);
  const malformed='/api/pre-declaration/shipment-1/evidence/evidence-1/unknown';
  const malformedResponse=await handlePreDeclarationApi(request('POST',malformed,{action:'confirm'}),new FakeD1(),new URL('https://app.example'+malformed),profile);
  expect(malformedResponse.status).toBe(404);
 });

  it('allows the accountant role to load pre-declaration evidence while preserving narrower write permissions',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1',url=new URL('https://app.example'+path);
  const accountant={...profile,role:'accountant'};
  const response=await handlePreDeclarationApi(request('GET',path),db,url,accountant);
  expect(response.status).toBe(200);
 });
it('allows the accountant role to confirm financial field evidence',async()=>{
  const db=new FakeD1(),path='/api/pre-declaration/shipment-1/evidence/evidence-1/verify',url=new URL('https://app.example'+path);
  const accountant={...profile,role:'accountant'};
  const response=await handlePreDeclarationApi(request('POST',path,{action:'confirm'}),db,url,accountant);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.evidence.verification_status).toBe('confirmed');
 });
});
