import { describe, expect, it } from 'vitest';
import {
  handleShipmentDocumentsApi,
  type ShipmentDocumentsDatabase,
  type ShipmentDocumentsStatement,
  type ShipmentDocumentsProfile,
} from './shipment-documents-api';

type Row = Record<string, unknown>;
const organizationId='org-a';
const profile:ShipmentDocumentsProfile={id:'user-a',organization_id:organizationId,role:'owner',is_active:true};
class FakeStatement implements ShipmentDocumentsStatement {
  values:unknown[]=[];
  constructor(readonly sql:string,private readonly db:FakeD1){}
  bind(...values:unknown[]){this.values=values;return this;}
  async first<T=Row>():Promise<T|null>{return this.db.first<T>(this.sql,this.values);}
  async all<T=Row>():Promise<{results:T[]}>{return this.db.all<T>(this.sql,this.values);}
}
class FakeD1 implements ShipmentDocumentsDatabase {
  shipment:Row|null={id:'shipment-a'};
  documents:Row[]=[];
  queries:Array<{sql:string;values:unknown[]}>=[];
  prepare(sql:string){return new FakeStatement(sql,this);}
  async first<T>(sql:string,values:unknown[]):Promise<T|null>{
    this.queries.push({sql,values});
    if(sql.includes('FROM shipments')) return (this.shipment&&values[0]==='shipment-a'&&values[1]===organizationId?this.shipment:null) as T|null;
    throw new Error('Unexpected query: '+sql);
  }
  async all<T>(sql:string,values:unknown[]):Promise<{results:T[]}>{
    this.queries.push({sql,values});
    if(sql.includes('FROM shipment_documents d')) {
      return {results:this.documents.filter(row=>row.organization_id===values[1]&&row.shipment_id===values[0]&&!row.is_archived) as T[]};
    }
    throw new Error('Unexpected query: '+sql);
  }
}
const makeRequest=(method:string,path:string,origin='https://staging.example')=>new Request('https://staging.example'+path,{
  method,headers:{...(method==='GET'?{}:{origin}),accept:'application/json'},
});
const makeUrl=(path:string)=>new URL('https://staging.example'+path);

describe('Cloudflare D1 shipment documents API',()=>{
  it('lists only active documents linked to the shipment in the current organization',async()=>{
    const db=new FakeD1();
    db.documents=[
      {id:'doc-a',organization_id:organizationId,shipment_id:'shipment-a',document_name:'بارنامه',tags:'["گمرکی"]',operation_sections:'["exit"]',is_archived:0,file_asset_id:'asset-a'},
      {id:'doc-foreign',organization_id:'org-b',shipment_id:'shipment-a',document_name:'foreign',is_archived:0},
      {id:'doc-archived',organization_id:organizationId,shipment_id:'shipment-a',document_name:'archived',is_archived:1},
    ];
    const path='/api/shipments/shipment-a/documents';
    const response=await handleShipmentDocumentsApi(makeRequest('GET',path),db,makeUrl(path),profile);
    const body=await response.json() as {documents:Row[];total:number};
    expect(response.status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.documents[0].id).toBe('doc-a');
    expect(body.documents[0].tags).toEqual(['گمرکی']);
    expect(body.documents[0].operation_sections).toEqual(['exit']);
  });

  it('does not expose a shipment belonging to another organization',async()=>{
    const db=new FakeD1();
    db.shipment=null;
    const path='/api/shipments/foreign/documents';
    const response=await handleShipmentDocumentsApi(makeRequest('GET',path),db,makeUrl(path),profile);
    expect(response.status).toBe(404);
    expect(db.queries).toHaveLength(1);
  });

  it('rejects cross-origin requests before querying D1',async()=>{
    const db=new FakeD1();
    const path='/api/shipments/shipment-a/documents';
    const response=await handleShipmentDocumentsApi(makeRequest('GET',path,'https://evil.example'),db,makeUrl(path),profile);
    expect(response.status).toBe(403);
    expect(db.queries).toHaveLength(0);
  });

  it('rejects client and accountant roles before querying D1',async()=>{
    for(const role of ['client','accountant']){
      const db=new FakeD1();
      const path='/api/shipments/shipment-a/documents';
      const response=await handleShipmentDocumentsApi(makeRequest('GET',path),db,makeUrl(path),{...profile,role});
      expect(response.status).toBe(403);
      expect(db.queries).toHaveLength(0);
    }
  });
});
