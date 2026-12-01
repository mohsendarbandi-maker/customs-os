import {describe,expect,it} from 'vitest';
import {
  handleCustomsDeclarationsApi,
  type CustomsDeclarationsD1Database,
  type CustomsDeclarationsD1Statement,
  type CustomsDeclarationsProfile,
} from './customs-declarations-api';

type Row=Record<string,unknown>;
const org='org-a';
const owner:CustomsDeclarationsProfile={id:'owner-a',organization_id:org,role:'owner',is_active:true};
const shipmentBase:Row={
  id:'shipment-a',organization_id:org,case_id:'case-a',client_id:'client-a',
  customs_office_id:'office-a',registration_order_id:'order-a',bill_of_lading_no:'BL-1',display_name:'محموله آزمایشی',
};
const customsBase:Row={
  shipment_id:'shipment-a',organization_id:org,customs_office_id:'office-a',
  customs_regime:'import_definitive',vessel_type:'ایرانی',tariff_code:'7200000000',
  cargo_description:'ورق فولاد',sata_code:null,
};
const fileBase:Row={
  id:'file-a',organization_id:org,shipment_id:'shipment-a',client_id:'client-a',
  original_name:'declaration.pdf',mime_type:'application/pdf',size_bytes:1234,
  file_asset_id:'asset-a',external_message_id:'message-a',
  metadata:{source:'cloudflare_worker_telegram_archive',telegramFileId:'telegram-file-a',telegramMessageId:'message-a'},
  storage_path:'telegram://asset-a',is_archived:0,
};
class FakeStatement implements CustomsDeclarationsD1Statement{
  values:unknown[]=[];
  constructor(readonly sql:string,private readonly db:FakeD1){}
  bind(...values:unknown[]){this.values=values;return this;}
  async first<T=Row>(){return this.db.first<T>(this.sql,this.values);}
  async all<T=Row>(){return this.db.all<T>(this.sql,this.values);}
  async run(){return {meta:{changes:this.db.run(this.sql,this.values)}};}
}
class FakeD1 implements CustomsDeclarationsD1Database{
  shipment:Row|null={...shipmentBase};
  customs:Row|null={...customsBase};
  file:Row|null={...fileBase};
  declaration:Row|null=null;
  workflow:Row|null=null;
  batches:string[][]=[];
  auditCount=0;
  queries:Array<{sql:string;values:unknown[]}>=[];
  prepare(sql:string){return new FakeStatement(sql,this);}
  async batch(statements:CustomsDeclarationsD1Statement[]){
    const batch=statements as FakeStatement[];
    this.batches.push(batch.map(item=>item.sql));
    return batch.map(statement=>({meta:{changes:this.run(statement.sql,statement.values)}}));
  }
  first<T>(sql:string,values:unknown[]):T|null{
    this.queries.push({sql,values});
    if(sql.startsWith('SELECT id,organization_id,case_id,client_id,customs_office_id')){
      return this.shipment&&this.shipment.id===values[0]&&this.shipment.organization_id===values[1]?{...this.shipment} as T:null;
    }
    if(sql.startsWith('SELECT shipment_id,organization_id,customs_office_id,customs_regime')){
      return this.customs&&this.customs.shipment_id===values[0]&&this.customs.organization_id===values[1]?{...this.customs} as T:null;
    }
    if(sql.startsWith('SELECT id,organization_id,shipment_id,client_id,original_name')){
      return this.file&&this.file.id===values[0]&&this.file.organization_id===values[1]?{...this.file} as T:null;
    }
    if(sql.startsWith('SELECT id FROM customs_declarations')){
      return this.declaration&&this.declaration.organization_id===values[0]&&
        String(this.declaration.kottaj_number).toLowerCase()===String(values[1]).toLowerCase()&&
        (values.length<3||this.declaration.id!==values[2])?{id:this.declaration.id} as T:null;
    }
    if(sql.startsWith('SELECT d.id,d.organization_id,d.case_id,d.shipment_id')){
      return this.declaration&&this.declaration.id===values[0]&&this.declaration.organization_id===values[1]
        ?{...this.declaration,shipment_name:this.shipment?.display_name,bill_of_lading_no:this.shipment?.bill_of_lading_no,
          vessel_type:this.customs?.vessel_type,tariff_code:this.customs?.tariff_code,cargo_description:this.customs?.cargo_description} as T:null;
    }
    if(sql.startsWith('SELECT COUNT(*) AS total FROM customs_declarations'))return {total:this.declaration?1:0} as T;
    throw new Error('Unexpected first: '+sql);
  }
  all<T>(sql:string,values:unknown[]):{results:T[]}{
    this.queries.push({sql,values});
    if(sql.startsWith('SELECT id,organization_id,case_id,shipment_id,kottaj_number')){
      return {results:this.declaration?[{...this.declaration} as T]:[]};
    }
    throw new Error('Unexpected all: '+sql);
  }
  run(sql:string,values:unknown[]):number{
    this.queries.push({sql,values});
    if(sql.startsWith('INSERT INTO customs_declarations')){
      const keys=['id','organization_id','case_id','customs_office_id','kottaj_number','declaration_date',
        'customs_path','total_duties_irr','created_at','updated_at','payment_reference','shipment_id',
        'workflow_stage','customs_regime','declaration_file_path','declaration_file_name',
        'declaration_file_uploaded_at','declaration_file_manager_file_id'];
      this.declaration=Object.fromEntries(keys.map((key,index)=>[key,values[index]]));
      return 1;
    }
    if(sql.startsWith('INSERT INTO customs_declaration_workflow')){
      this.workflow={id:values[0],organization_id:values[1],declaration_id:values[2],current_stage:values[3]};
      return 1;
    }
    if(sql.startsWith('UPDATE customs_declarations SET')){
      if(!this.declaration||this.declaration.id!==values[10]||this.declaration.organization_id!==values[11])return 0;
      const keys=['kottaj_number','declaration_date','customs_path','payment_reference','total_duties_irr',
        'declaration_file_path','declaration_file_name','declaration_file_uploaded_at','declaration_file_manager_file_id','updated_at'];
      keys.forEach((key,index)=>{this.declaration![key]=values[index];});
      return 1;
    }
    if(sql.startsWith('INSERT INTO customs_os_audit_events')){this.auditCount++;return 1;}
    throw new Error('Unexpected write: '+sql);
  }
}
const url=(path:string)=>new URL('https://staging.example'+path);
const req=(method:string,path:string,body?:unknown,origin='https://staging.example')=>new Request('https://staging.example'+path,{
  method,headers:{...(method==='GET'?{}:{origin,'content-type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
});
const valid={
  shipmentId:'shipment-a',kottajNumber:'K-1405-0001',declarationDate:'2026-04-15T10:00:00.000Z',
  customsPath:'yellow',paymentReference:'PAY-001',totalDutiesIrr:1200000,
  declarationFileManagerFileId:'file-a',
};

describe('Cloudflare D1 customs declarations API',()=>{
  it('creates declaration, initializes workflow and links existing Telegram-archived file atomically',async()=>{
    const db=new FakeD1();const path='/api/declarations';
    const response=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),owner);
    const body=await response.json() as {ok:boolean;declaration:Row};
    expect(response.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.declaration.case_id).toBe('case-a');
    expect(body.declaration.customs_office_id).toBe('office-a');
    expect(body.declaration.customs_regime).toBe('import_definitive');
    expect(body.declaration.workflow_stage).toBe(4);
    expect(body.declaration.declaration_file_manager_file_id).toBe('file-a');
    expect(db.workflow?.current_stage).toBe('evaluation');
    expect(db.batches).toHaveLength(1);
    expect(db.auditCount).toBe(1);
  });
  it('requires a saved pre-declaration and refuses a customs declaration without it',async()=>{
    const db=new FakeD1();db.customs=null;
    const path='/api/declarations';
    const response=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),owner);
    const body=await response.json() as {error:string};
    expect(response.status).toBe(409);
    expect(body.error).toBe('PRE_DECLARATION_REQUIRED');
    expect(db.batches).toHaveLength(0);
  });
  it('enforces organization scope and blocks clients from creating declarations',async()=>{
    const db=new FakeD1();db.shipment={...shipmentBase,organization_id:'other-org'};
    const path='/api/declarations';
    const response=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),owner);
    expect(response.status).toBe(404);
    const client=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),{...owner,role:'client',client_id:'client-a'});
    expect(client.status).toBe(403);
  });
  it('blocks duplicate kottaj numbers and files outside the shipment/client scope',async()=>{
    const db=new FakeD1();db.declaration={id:'old-decl',organization_id:org,kottaj_number:'K-1405-0001'};
    const path='/api/declarations';
    const duplicate=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),owner);
    expect(duplicate.status).toBe(409);
    const other=new FakeD1();other.file={...fileBase,shipment_id:'other-shipment',client_id:'client-b'};
    const conflict=await handleCustomsDeclarationsApi(req('POST',path,valid),other,url(path),owner);
    const body=await conflict.json() as {error:string};
    expect(conflict.status).toBe(409);
    expect(body.error).toBe('DECLARATION_FILE_SCOPE_MISMATCH');
  });
  it('refuses to link a File Manager row without a confirmed Telegram receipt',async()=>{
    const db=new FakeD1();
    db.file={...fileBase,external_message_id:null,metadata:{source:'legacy-metadata-only'}};
    const path='/api/declarations';
    const response=await handleCustomsDeclarationsApi(req('POST',path,valid),db,url(path),owner);
    const body=await response.json() as {error:string};
    expect(response.status).toBe(409);
    expect(body.error).toBe('DECLARATION_FILE_BINARY_NOT_CONFIRMED');
    expect(db.batches).toHaveLength(0);
  });
  it('updates declaration values without deleting or replacing the archived file when no new file is selected',async()=>{
    const db=new FakeD1();
    const firstPath='/api/declarations';
    const created=await handleCustomsDeclarationsApi(req('POST',firstPath,{...valid,declarationFileManagerFileId:null}),db,url(firstPath),owner);
    expect(created.status).toBe(201);
    const id=String(db.declaration?.id);
    const path='/api/declarations/'+id;
    const update=await handleCustomsDeclarationsApi(req('PATCH',path,{
      kottajNumber:'K-1405-0002',declarationDate:'2026-04-16T10:00:00.000Z',
      customsPath:'green',paymentReference:'PAY-002',totalDutiesIrr:2500000,
    }),db,url(path),owner);
    expect(update.status).toBe(200);
    expect(db.declaration?.declaration_file_manager_file_id).toBe(null);
    expect(db.auditCount).toBe(2);
  });
});
