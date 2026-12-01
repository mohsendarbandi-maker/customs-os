import { describe,expect,it } from 'vitest';
import {
  handleShipmentCustomsDataApi,
  type ShipmentCustomsD1Database,
  type ShipmentCustomsD1Statement,
  type ShipmentCustomsProfile,
} from './shipment-customs-data-api';

type Row=Record<string,unknown>;
const org='org-a';
const owner:ShipmentCustomsProfile={id:'owner-a',organization_id:org,role:'owner',client_id:null,is_active:true};
const shipmentBase:Row={
  id:'shipment-a',organization_id:org,case_id:'case-a',client_id:'client-a',
  registration_order_id:'order-a',customs_office_id:null,
  net_weight_kg:900,gross_weight_kg:1000,cargo_count:10,cargo_count_unit:'رول',
  bill_of_lading_no:'BL-1',case_registration_order_no:'ORD-1',case_customs_regime:null,
};
const customsBase:Row={
  shipment_id:'shipment-a',organization_id:org,customs_office_id:'office-a',customs_regime:'import_definitive',
  vessel_type:'ایرانی',registration_order_no:'ORD-1',registration_order_date_shamsi:'1405/01/01',
  proforma_no:'PF-1',invoice_no:'INV-1',proforma_date:'2026-01-02',invoice_date:'2026-01-03',package_count:10,warehouse_receipt_no:'WR-1',warehouse_receipt_date_shamsi:'1405/01/02',
  cargo_description:'کالا',origin_country:'چین',transaction_country:'امارات',delivery_term:'CIF',
  invoice_amount:5000,invoice_currency:'USD',bank_name:'بانک الف',bank_branch:'شعبه اصلی',
  bank_branch_code:'001',lc_number:'LC-1',duty_rate:5,tariff_code:'1234567890',
  net_weight_kg:900,gross_weight_kg:1000,bill_of_lading:'BL-1',insurance_irr:200,
  required_documents:'بارنامه، فاکتور',sata_code:null,source_method:'manual',source_text:null,
  created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',
};
const orderBase:Row={
  id:'order-a',organization_id:org,order_number:'ORD-1',order_date:'2026-01-01',currency:'USD',
  bank_name:'بانک الف',bank_branch:'شعبه اصلی',bank_branch_code:'001',payment_instrument_code:'LC-1',
  net_weight_kg:2000,gross_weight_kg:2200,value_amount:10000,client_id:'client-a',case_id:'case-a',is_closed:0,
};
class FakeStatement implements ShipmentCustomsD1Statement {
  values:unknown[]=[];
  constructor(readonly sql:string,private readonly db:FakeD1){}
  bind(...values:unknown[]){this.values=values;return this;}
  async first<T=Row>(){return this.db.first<T>(this.sql,this.values);}
  async all<T=Row>(){return this.db.all<T>(this.sql,this.values);}
  async run(){return {meta:{changes:this.db.run(this.sql,this.values)}};}
}
class FakeD1 implements ShipmentCustomsD1Database {
  shipment:Row={...shipmentBase};
  data:Row|null={...customsBase};
  order:Row|null={...orderBase};
  office:Row|null={id:'office-a'};
  offices:Row[]=[{id:'office-a',code:'010',name:'گمرک بندرعباس',city:'بندرعباس',is_active:1}];
  batches:string[][]=[];
  queries:Array<{sql:string;values:unknown[]}>=[];
  auditRows=0;
  prepare(sql:string){return new FakeStatement(sql,this);}
  async batch(statements:ShipmentCustomsD1Statement[]){
    const list=statements as FakeStatement[];
    this.batches.push(list.map(item=>item.sql));
    for(const statement of list)this.run(statement.sql,statement.values);
    return [];
  }
  first<T>(sql:string,values:unknown[]):T|null{
    this.queries.push({sql,values});
    if(sql.startsWith('SELECT s.id,s.organization_id')) {
      if(this.shipment.id!==values[0]||this.shipment.organization_id!==values[1])return null;
      return {...this.shipment} as T;
    }
    if(sql.startsWith('SELECT * FROM shipment_customs_data')) {
      return this.data&&this.data.shipment_id===values[0]&&this.data.organization_id===values[1]?{...this.data} as T:null;
    }
    if(sql.startsWith('SELECT id FROM customs_offices'))return this.office&&this.office.id===values[0]?{id:this.office.id} as T:null;
    if(sql.startsWith('SELECT id,organization_id,order_number,order_date,currency')) {
      return this.order&&this.order.organization_id===values[0]&&this.order.id===values[1]?{...this.order} as T:null;
    }
    if(sql.startsWith('SELECT COALESCE(SUM(COALESCE(s.net_weight_kg')){
      return {used_net:0,used_gross:0,used_value:0} as T;
    }
    throw new Error('Unexpected first: '+sql);
  }
  all<T>(sql:string,values:unknown[]):{results:T[]}{
    this.queries.push({sql,values});
    if(sql.startsWith('SELECT id,code,name,city,is_active FROM customs_offices'))return {results:this.offices as T[]};
    if(sql.startsWith('SELECT id,organization_id,order_number,order_date,currency')) {
      const match=this.order&&this.order.organization_id===values[0]&&this.order.client_id===values[1]?[{...this.order}]:[];
      return {results:match as T[]};
    }
    if(sql.startsWith('SELECT id,organization_id,order_number,client_id')) {
      const matches=this.order&&this.order.organization_id===values[0]&&this.order.order_number===values[1]?[{...this.order},{...this.order,id:'order-duplicate'}]:[];
      return {results:matches as T[]};
    }
    throw new Error('Unexpected all: '+sql);
  }
  run(sql:string,values:unknown[]):number{
    this.queries.push({sql,values});
    if(sql.startsWith('INSERT INTO shipment_customs_data')) {
      const keys=['shipment_id','organization_id','customs_office_id','customs_regime','vessel_type',
        'registration_order_no','registration_order_date_shamsi','proforma_no','invoice_no','proforma_date','invoice_date','package_count','warehouse_receipt_no',
        'warehouse_receipt_date_shamsi','cargo_description','origin_country','transaction_country',
        'delivery_term','invoice_amount','invoice_currency','bank_name','bank_branch','bank_branch_code',
        'lc_number','duty_rate','tariff_code','net_weight_kg','gross_weight_kg','bill_of_lading',
        'insurance_irr','required_documents','sata_code','source_method','source_text','created_by','created_at','updated_at'];
      this.data=Object.fromEntries(keys.map((key,index)=>[key,values[index]]));
      return 1;
    }
    if(sql.startsWith('UPDATE shipments SET')) {
      const [registration_order_id,customs_office_id,net_weight_kg,gross_weight_kg,updated_at]=values;
      Object.assign(this.shipment,{registration_order_id,customs_office_id,net_weight_kg,gross_weight_kg,updated_at});
      return 1;
    }
    if(sql.startsWith('UPDATE cases SET'))return 1;
    if(sql.startsWith('INSERT INTO customs_os_audit_events')){this.auditRows++;return 1;}
    throw new Error('Unexpected write: '+sql);
  }
}
const req=(method:string,path:string,body?:unknown,origin='https://staging.example')=>new Request('https://staging.example'+path,{
  method,headers:method==='GET'?{}:{origin,'content-type':'application/json'},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
});
const url=(path:string)=>new URL('https://staging.example'+path);
const validInput={
  customsOfficeId:'office-a',customsRegime:'import_definitive',registrationOrderId:'order-a',
  vesselType:'ایرانی',registrationOrderDateShamsi:'1405/01/01',packageCount:10,
  warehouseReceiptNo:'WR-1',warehouseReceiptDateShamsi:'1405/01/02',cargoDescription:'کالا',
  originCountry:'چین',transactionCountry:'امارات',deliveryTerm:'CIF',invoiceAmount:5000,
  invoiceCurrency:'USD',dutyRate:5,tariffCode:'1234567890',netWeightKg:900,grossWeightKg:1000,
  billOfLading:'BL-1',insuranceIrr:200,requiredDocuments:'بارنامه، فاکتور',sourceMethod:'manual',
};

describe('Cloudflare D1 shipment customs data API',()=>{
  it('does not expect a shipment registration_order_no column; the linked D1 order is resolved by id',async()=>{
    const db=new FakeD1();const path='/api/shipments/shipment-a/customs-data';
    const response=await handleShipmentCustomsDataApi(req('GET',path),db,url(path),owner);
    expect(response.status).toBe(200);
    const shipmentQuery=db.queries.find(query=>query.sql.startsWith('SELECT s.id,s.organization_id'));
    expect(shipmentQuery?.sql).not.toContain('s.registration_order_no');
    expect(shipmentQuery?.sql).toContain('s.registration_order_id');
    expect(shipmentQuery?.sql).toContain('c.registration_order_no AS case_registration_order_no');
  });
  it('reads pre-declaration data, linked order bank profile and active customs offices',async()=>{
    const db=new FakeD1();const response=await handleShipmentCustomsDataApi(req('GET','/api/shipments/shipment-a/customs-data'),db,url('/api/shipments/shipment-a/customs-data'),owner);
    const body=await response.json() as {ok:boolean;customsData:Row;registrationOrder:Row;customsOffices:Row[]};
    expect(response.status).toBe(200);
    expect(body.customsData.registration_order_no).toBe('ORD-1');
    expect(body.registrationOrder.payment_instrument_code).toBe('LC-1');
    expect(body.customsOffices).toHaveLength(1);
    expect(db.queries.every(q=>q.values.includes(org)||q.sql.startsWith('SELECT id,code'))).toBe(true);
  });
  it('rejects cross-organization shipments and cross-organization client access',async()=>{
    const db=new FakeD1();db.shipment={...shipmentBase,organization_id:'other-org'};
    const urlValue=url('/api/shipments/shipment-a/customs-data');
    const response=await handleShipmentCustomsDataApi(req('GET',urlValue.pathname),db,urlValue,owner);
    expect(response.status).toBe(404);
    const clientResponse=await handleShipmentCustomsDataApi(req('GET',urlValue.pathname),db,urlValue,{...owner,role:'client',client_id:'client-other'});
    expect(clientResponse.status).toBe(404);
  });
  it('persists pre-declaration fields in one atomic D1 batch with an audit event',async()=>{
    const db=new FakeD1();const path='/api/shipments/shipment-a/customs-data';
    const response=await handleShipmentCustomsDataApi(req('PUT',path,validInput),db,url(path),owner);
    const body=await response.json() as {ok:boolean;customsData:Row;registrationOrder:Row};
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(db.batches).toHaveLength(1);
    expect(db.auditRows).toBe(1);
    expect(body.customsData.registration_order_no).toBe('ORD-1');
    expect(body.customsData.bank_name).toBe('بانک الف');
    expect(body.customsData.lc_number).toBe('LC-1');
    expect(body.customsData.proforma_no).toBe('PF-1');
    expect(body.customsData.invoice_no).toBe('INV-1');
    expect(body.customsData.proforma_date).toBe('2026-01-02');
    expect(body.customsData.invoice_date).toBe('2026-01-03');
    expect(db.shipment.customs_office_id).toBe('office-a');
  });
  it('rejects invalid customs office and non-matching registration orders before write',async()=>{
    const db=new FakeD1();const path='/api/shipments/shipment-a/customs-data';
    db.office=null;
    const badOffice=await handleShipmentCustomsDataApi(req('PUT',path,validInput),db,url(path),owner);
    expect(badOffice.status).toBe(404);
    expect(db.batches).toHaveLength(0);
    const mismatchDb=new FakeD1();mismatchDb.order={...orderBase,client_id:'client-b'};
    const mismatch=await handleShipmentCustomsDataApi(req('PUT',path,validInput),mismatchDb,url(path),owner);
    expect(mismatch.status).toBe(409);
    expect(mismatchDb.batches).toHaveLength(0);
  });
  it('blocks net, gross and value over-allocation against the organization-wide order totals',async()=>{
    const db=new FakeD1();db.order={...orderBase,net_weight_kg:800};
    const path='/api/shipments/shipment-a/customs-data';
    const response=await handleShipmentCustomsDataApi(req('PUT',path,validInput),db,url(path),owner);
    expect(response.status).toBe(409);
    const payload=await response.json() as {error:string};
    expect(payload.error).toBe('REGISTRATION_ORDER_NET_WEIGHT_EXCEEDED');
    expect(db.batches).toHaveLength(0);
  });
  it('rejects cross-origin writes and read-only client mutations',async()=>{
    const db=new FakeD1();const path='/api/shipments/shipment-a/customs-data';
    const cross=await handleShipmentCustomsDataApi(req('PUT',path,validInput,'https://attacker.example'),db,url(path),owner);
    expect(cross.status).toBe(403);
    const readOnly=await handleShipmentCustomsDataApi(req('PUT',path,validInput),db,url(path),{...owner,role:'client'});
    expect(readOnly.status).toBe(403);
  });
});
