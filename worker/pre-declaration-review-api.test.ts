import { describe, expect, it } from 'vitest';
import { handlePreDeclarationApi, type PreDeclarationD1Database, type PreDeclarationD1Statement } from './pre-declaration-api';
import { CUSTOMS_PRE_DECLARATION_FIELDS } from '../src/lib/customsPreDeclarationCompare';

class ReviewStatement implements PreDeclarationD1Statement {
  values: unknown[] = [];
  constructor(readonly sql:string, readonly db:ReviewDb) {}
  bind(...values:unknown[]){this.values=values;return this}
  async first<T=Record<string,unknown>>(){return this.db.first<T>(this.sql,this.values)}
  async all<T=Record<string,unknown>>(){return {results:[] as T[]}}
  async run(){return this.db.run(this.sql,this.values)}
}
class ReviewDb implements PreDeclarationD1Database {
  executed:Array<{sql:string;values:unknown[]}>=[];
  review:Record<string,unknown>|null=null;
  fileExists=true;
  saved:Record<string,unknown>;
  constructor(){
    this.saved={};
    const columns:Record<string,string>={vesselType:'vessel_type',regNumber:'registration_order_no',regDate:'registration_order_date_shamsi',packageCount:'package_count',warehouseReceiptNo:'warehouse_receipt_no',warehouseReceiptDate:'warehouse_receipt_date_shamsi',cargoDescription:'cargo_description',originCountry:'origin_country',transactionCountry:'transaction_country',deliveryTerm:'delivery_term',invoiceAmount:'invoice_amount',invoiceCurrency:'invoice_currency',bankBranchCode:'bank_branch_code',bankName:'bank_name',bankBranch:'bank_branch',lcNumber:'lc_number',dutyRate:'duty_rate',tariffCode:'tariff_code',netWeight:'net_weight_kg',grossWeight:'gross_weight_kg',billOfLading:'bill_of_lading',sataCode:'sata_code',insuranceIrr:'insurance_irr'};
    for(const field of CUSTOMS_PRE_DECLARATION_FIELDS){
      const value=['packageCount','invoiceAmount','dutyRate','netWeight','grossWeight','insuranceIrr'].includes(field.key)?'1':'x';
      this.saved[columns[field.key]]=field.optional?'':value;
    }
  }
  prepare(sql:string){return new ReviewStatement(sql,this)}
  async batch(statements:PreDeclarationD1Statement[]){for(const item of statements as ReviewStatement[])this.executed.push({sql:item.sql,values:item.values});return []}
  first<T>(sql:string,values:unknown[]):T|null{
    if(sql.includes('FROM shipments WHERE id=?'))return {id:'shipment-1'} as T;
    if(sql.includes('FROM file_manager_files WHERE file_asset_id=?'))return (this.fileExists?{file_asset_id:'asset-1',original_name:'customs-pre.pdf'}:null) as T|null;
    if(sql.includes('FROM shipment_customs_data'))return this.saved as T;
    if(sql.includes('FROM customs_pre_declaration_reviews WHERE id=?'))return (this.review&&this.review.id===values[0]?this.review:null) as T|null;
    return null;
  }
  async run(sql:string,values:unknown[]){this.executed.push({sql,values});return {meta:{changes:1}}}
}
const profile={id:'owner-1',organization_id:'org-1',role:'owner',is_active:true};
const makeRequest=(path:string,body:unknown,role='owner')=>{
 const request=new Request('https://app.example'+path,{method:'POST',headers:{origin:'https://app.example','content-type':'application/json'},body:JSON.stringify(body)});
 return {request,profile:{...profile,role}};
};
const extractedValues=Object.fromEntries(CUSTOMS_PRE_DECLARATION_FIELDS.map(field=>[field.key,
  field.optional?'':(['packageCount','invoiceAmount','dutyRate','netWeight','grossWeight','insuranceIrr'].includes(field.key)?'1':'x')
]));

describe('customs pre-declaration review API',()=>{
  it('stores the customs-issued PDF review separately and audits the uploaded archive asset',async()=>{
    const db=new ReviewDb(),path='/api/pre-declaration/shipment-1/customs-pre-declaration-review';
    const {request}=makeRequest(path,{action:'save',fileAssetId:'asset-1',documentName:'customs-pre.pdf',extractedValues});
    const response=await handlePreDeclarationApi(request,db,new URL('https://app.example'+path),profile);
    const body=await response.json() as any;
    expect(response.status).toBe(200);
    expect(body.review.status).toBe('pending');
    expect(db.executed.some(item=>item.sql.includes('INSERT INTO customs_pre_declaration_reviews'))).toBe(true);
    expect(db.executed.some(item=>item.sql.includes('customs_pre_declaration_review'))).toBe(true);
  });

  it('rejects a file asset that is not a customs pre-declaration attached to this shipment',async()=>{
    const db=new ReviewDb();db.fileExists=false;
    const path='/api/pre-declaration/shipment-1/customs-pre-declaration-review';
    const {request}=makeRequest(path,{action:'save',fileAssetId:'asset-1',documentName:'customs-pre.pdf',extractedValues});
    const response=await handlePreDeclarationApi(request,db,new URL('https://app.example'+path),profile);
    expect(response.status).toBe(404);
  });

  it('rechecks all fields against the latest saved Stage 2 data before approving',async()=>{
    const db=new ReviewDb();
    db.review={id:'review-1',file_asset_id:'asset-1',document_name:'customs-pre.pdf',extracted_values_json:JSON.stringify(extractedValues),status:'pending'};
    const path='/api/pre-declaration/shipment-1/customs-pre-declaration-review';
    const {request}=makeRequest(path,{action:'approve',reviewId:'review-1'});
    const response=await handlePreDeclarationApi(request,db,new URL('https://app.example'+path),profile);
    const body=await response.json() as any;
    expect(response.status).toBe(200);
    expect(body.approved).toBe(true);
    expect(db.executed.some(item=>item.sql.includes("SET status='approved'"))).toBe(true);
  });

  it('blocks approval when the current saved Stage 2 value differs from the customs PDF',async()=>{
    const db=new ReviewDb();
    db.saved.tariff_code='9999';
    db.review={id:'review-1',file_asset_id:'asset-1',document_name:'customs-pre.pdf',extracted_values_json:JSON.stringify(extractedValues),status:'pending'};
    const path='/api/pre-declaration/shipment-1/customs-pre-declaration-review';
    const {request}=makeRequest(path,{action:'approve',reviewId:'review-1'});
    const response=await handlePreDeclarationApi(request,db,new URL('https://app.example'+path),profile);
    expect(response.status).toBe(409);
    expect(db.executed.some(item=>item.sql.includes("SET status='approved'"))).toBe(false);
  });

  it('allows only owner/admin to approve the customs pre-declaration',async()=>{
    const db=new ReviewDb(),path='/api/pre-declaration/shipment-1/customs-pre-declaration-review';
    const {request,profile:broker}=makeRequest(path,{action:'approve',reviewId:'review-1'},'broker');
    const response=await handlePreDeclarationApi(request,db,new URL('https://app.example'+path),broker);
    expect(response.status).toBe(403);
  });
});
