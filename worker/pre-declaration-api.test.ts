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
 shipment={id:'shipment-1',organization_id:'org-1',client_id:'client-1',registration_order_id:'order-1',customs_office_id:'office-1',case_id:'case-1',shipping_line:'Carrier',bill_of_lading_no:'BL-1',cargo_count:20,cargo_count_unit:'رول',net_weight_kg:1000,gross_weight_kg:1050,current_status:'in_transit',display_name:'محموله تست',case_registration_order_no:'RO-1',client_name:'صاحب کالا'};
 order={id:'order-1',client_id:'client-1',order_number:'RO-1',order_date:'1405/01/01',currency:'USD',value_amount:10000,net_weight_kg:1000,gross_weight_kg:1050,bank_name:'Bank',bank_branch:'Branch',bank_branch_code:'001',payment_instrument_code:'LC-1',is_closed:0};
 office={id:'office-1',code:'20100',name:'گمرک انزلی',city:'بندر انزلی',is_active:1,organization_id:null};
 officeExists=true;
 prepared:string[]=[];
 prepare(sql:string){this.prepared.push(sql);return new Statement(sql,this)}
 async batch(statements:PreDeclarationD1Statement[]){for(const s of statements as Statement[])this.statements.push(s.sql);return []}
 first<T>(sql:string,values:unknown[]):T|null{
  if(sql.includes('FROM shipments s LEFT JOIN cases'))return this.shipment as T;
  if(sql.includes('FROM registration_orders WHERE id=?'))return this.order as T;
  if(sql.includes('FROM registration_orders WHERE organization_id=?'))return this.order as T;
  if(sql.includes('FROM shipments WHERE id=?'))return {id:'shipment-1',case_id:'case-1'} as T;
  if(sql.includes('FROM customs_offices WHERE id=?'))return (this.officeExists?this.office:null) as T|null;
  if(sql.includes('FROM shipment_customs_data'))return null;
  if(sql.includes('FROM clients'))return {name:'صاحب کالا'} as T;
  return null;
 }
 all<T>(sql:string,values:unknown[]){
  if(sql.includes('FROM shipment_documents'))return {results:[{id:'doc-1',shipment_id:'shipment-1',document_name:'قبض انبار',original_file_name:'receipt.pdf',storage_path:'',mime_type:'application/pdf',size_bytes:100,file_asset_id:'asset-1',source:'shipment_documents'}] as T[]};
  if(sql.includes('FROM customs_documents'))return {results:[] as T[]};
  if(sql.includes('FROM customs_offices'))return {results:[this.office] as T[]};
  return {results:[] as T[]};
 }
 run(sql:string,values:unknown[]){this.statements.push(sql);return {meta:{changes:1}}}
}
const profile={id:'owner-1',organization_id:'org-1',role:'owner',is_active:true};
const request=(method:string,path:string,body?:unknown,origin='https://app.example')=>new Request('https://app.example'+path,{method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});

describe('pre-declaration D1 API',()=>{
 it('loads shipment, canonical documents, customs offices and linked registration order from D1',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const response=await handlePreDeclarationApi(request('GET',url.pathname),db,url,profile);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(body.shipment.id).toBe('shipment-1');
  expect(body.documents[0].file_asset_id).toBe('asset-1');
  expect(body.offices[0].id).toBe('office-1');
  expect(body.registrationOrder.order_number).toBe('RO-1');
 });
 it('saves customs data and synchronizes the shipment and case office in one D1 batch',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const response=await handlePreDeclarationApi(request('POST',url.pathname,{
   customsOfficeId:'office-1',customsRegime:'import_definitive',registrationOrderId:'order-1',
   values:{warehouseReceiptNo:'WH-1',packageCount:'20',netWeight:'1000',grossWeight:'1050',sataCode:'SATA-1'},
   needed:'گواهی مبدأ',sourceMethod:'manual',
  }),db,url,profile);
  expect(response.status).toBe(200);
  expect(db.statements.some(sql=>sql.includes('INSERT INTO shipment_customs_data'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE shipments SET customs_office_id')&&sql.includes('registration_order_id=COALESCE'))).toBe(true);
  expect(db.statements.some(sql=>sql.includes('UPDATE cases SET customs_office_id'))).toBe(true);
 });
 it('rejects cross-origin writes and invalid customs offices',async()=>{
  const db=new FakeD1(),url=new URL('https://app.example/api/pre-declaration/shipment-1');
  const cross=await handlePreDeclarationApi(request('POST',url.pathname,{customsOfficeId:'office-1',customsRegime:'import_definitive'},'https://evil.example'),db,url,profile);
  expect(cross.status).toBe(403);
  db.officeExists=false;
  const invalid=await handlePreDeclarationApi(request('POST',url.pathname,{customsOfficeId:'missing',customsRegime:'import_definitive'}),db,url,profile);
  expect(invalid.status).toBe(404);
 });
});
