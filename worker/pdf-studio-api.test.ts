import {describe,expect,it} from 'vitest';
import {handlePdfStudioApi,type PdfStudioD1Database,type PdfStudioD1Statement} from './pdf-studio-api';
type Row=Record<string,unknown>;
class Statement implements PdfStudioD1Statement{
 values:unknown[]=[];
 constructor(readonly sql:string,private readonly db:FakeD1){}
 bind(...values:unknown[]){this.values=values;return this;}
 async first<T=Record<string,unknown>>(){return this.db.first<T>(this.sql,this.values);}
 async all<T=Record<string,unknown>>(){return this.db.all<T>(this.sql,this.values);}
 async run(){return {meta:{changes:this.db.run(this.sql,this.values)}};}
}
class FakeD1 implements PdfStudioD1Database{
 samples:Row[]=[];files:Row[]=[];audits:Row[]=[];lastChanges=0;
 prepare(sql:string){return new Statement(sql,this);}
 async batch(statements:PdfStudioD1Statement[]){let changes=0;for(const statement of statements as Statement[])changes=this.run(statement.sql,statement.values,changes);return[];}
 first<T>(sql:string,v:unknown[]):T|null{
  if(sql.includes('COUNT(*) AS total')&&sql.includes('file_manager_files'))return {total:this.files.filter(f=>f.organization_id===v[0]).length} as T;
  if(sql.includes('FROM pdf_document_recognition_samples')&&sql.includes('sample_hash=?')){
   const row=this.samples.find(s=>s.organization_id===v[0]&&s.document_type===v[1]&&s.sample_hash===v[2]&&!s.deleted_at);
   return row?{...row} as T:null;
  }
  if(sql.includes('FROM pdf_document_recognition_samples')&&sql.includes('id=?')){
   const row=this.samples.find(s=>s.id===v[0]&&s.organization_id===v[1]&&!s.deleted_at);
   return row?{...row} as T:null;
  }
  throw new Error('Unexpected first: '+sql);
 }
 all<T>(sql:string,v:unknown[]){
  if(sql.includes('FROM file_manager_files f INNER JOIN'))return {results:this.files.filter(f=>f.organization_id===v[0]&&!f.is_archived).slice(Number(v[2]),Number(v[2])+Number(v[1])) as T[]};
  if(sql.includes('FROM pdf_document_recognition_samples'))return {results:this.samples.filter(s=>s.organization_id===v[0]&&!s.deleted_at).map(s=>({...s})) as T[]};
  throw new Error('Unexpected all: '+sql);
 }
 run(sql:string,v:unknown[],previous=0){
  if(sql.startsWith('INSERT OR IGNORE INTO pdf_document_recognition_samples')){
   const row={id:v[0],organization_id:v[1],document_type:v[2],sample_name:v[3],source_filename:v[4],source_mime_type:v[5],sample_hash:v[6],page_count:v[7],features_json:v[8],created_by:v[9],created_at:v[10],updated_at:v[11],deleted_at:null};
   const exists=this.samples.some(s=>s.organization_id===v[1]&&s.document_type===v[2]&&s.sample_hash===v[6]&&!s.deleted_at);
   if(exists)return 0;this.samples.push(row);return 1;
  }
  if(sql.startsWith('INSERT INTO customs_os_audit_events')){
   if(previous>0)this.audits.push({id:v[0],organization_id:v[1],actor_user_id:v[2],action:v[3],entity_type:v[4],entity_id:v[5],before_json:v[6],after_json:v[7],request_id:v[8],created_at:v[9]});
   return previous>0?1:0;
  }
  if(sql.startsWith('UPDATE pdf_document_recognition_samples SET')){
   const row=this.samples.find(s=>s.id===v[2]&&s.organization_id===v[3]&&!s.deleted_at);
   if(!row)return 0;(row as Row).deleted_at=v[0];(row as Row).updated_at=v[1];return 1;
  }
  return 0;
 }
}
const owner={id:'owner-a',organization_id:'org-a',role:'owner',is_active:true};
const features={version:1,featureSource:'local-text-and-ocr',pages:[{tokens:['بارنامه','شناسه'],anchors:[{token:'بارنامه',x:0.5,y:0.2,weight:1}],numericShapes:['digits_8'],textLength:20}]};
const request=(method:string,path:string,body?:unknown,origin='https://stage.example')=>new Request('https://stage.example'+path,{
 method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),
});
describe('Cloudflare D1 PDF Studio API',()=>{
 it('lists only image and PDF source binaries from the authenticated organization',async()=>{
  const db=new FakeD1();db.files=[
   {id:'f1',organization_id:'org-a',is_archived:0,folder_id:'folder-a',file_asset_id:'asset-a',original_name:'bill.pdf',mime_type:'application/pdf',size_bytes:100,metadata:'{}',created_at:'2026-11-29T10:00:00Z'},
   {id:'foreign',organization_id:'org-b',is_archived:0,folder_id:'f2',file_asset_id:'asset-b',original_name:'secret.pdf',mime_type:'application/pdf',size_bytes:100,metadata:'{}',created_at:'2026-11-29T10:00:00Z'},
  ];
  const url=new URL('https://stage.example/api/pdf-studio/files?limit=100&offset=0');
  const res=await handlePdfStudioApi(request('GET',url.pathname+url.search),db,url,owner);
  const body=await res.json() as {items:Row[];total:number};
  expect(res.status).toBe(200);expect(body.total).toBe(1);expect(body.items[0].file_asset_id).toBe('asset-a');
 });
 it('creates one organization-scoped recognition sample and writes an audit event',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/pdf-studio/recognition-samples');
  const input={documentType:'بارنامه',sampleName:'نمونه اول',sourceFilename:'bill.pdf',sourceMimeType:'application/pdf',sampleHash:'a'.repeat(64),pageCount:1,features};
  const res=await handlePdfStudioApi(request('POST',url.pathname,input),db,url,owner);
  const body=await res.json() as {sample:Row;replayed:boolean};
  expect(res.status).toBe(201);expect(body.sample.document_type).toBe('بارنامه');expect(body.replayed).toBe(false);
  expect(db.samples).toHaveLength(1);expect(db.audits).toHaveLength(1);expect(db.audits[0].entity_type).toBe('pdf_document_recognition_sample');
 });
 it("returns an existing duplicate organization sample without creating another row",async()=>{
  const db=new FakeD1();db.samples.push({id:'existing',organization_id:'org-a',document_type:'بارنامه',sample_name:'نمونه خصوصی',source_filename:'secret.pdf',source_mime_type:'application/pdf',sample_hash:'b'.repeat(64),page_count:1,features_json:JSON.stringify(features),created_by:'owner-a',created_at:'2026-11-28T00:00:00Z',updated_at:'2026-11-28T00:00:00Z',deleted_at:null});
  const url=new URL('https://stage.example/api/pdf-studio/recognition-samples');
  const input={documentType:'بارنامه',sampleName:'نمونه تکراری',sourceFilename:'again.pdf',sourceMimeType:'application/pdf',sampleHash:'b'.repeat(64),pageCount:1,features};
  const res=await handlePdfStudioApi(request('POST',url.pathname,input),db,url,{...owner,id:'user-b'});
  const body=await res.json() as {sample:Row;replayed:boolean};
  expect(res.status).toBe(200);expect(body.replayed).toBe(true);expect(body.sample.id).toBe('existing');
  expect(db.samples).toHaveLength(1);expect(db.audits).toHaveLength(0);
 });
 it('soft-deletes a recognition sample and preserves the audit trail',async()=>{
  const db=new FakeD1();db.samples.push({id:'s1',organization_id:'org-a',document_type:'بارنامه',sample_name:'A',source_filename:'a.pdf',source_mime_type:'application/pdf',sample_hash:'c'.repeat(64),page_count:1,features_json:JSON.stringify(features),created_by:'owner-a',created_at:'2026-11-28T00:00:00Z',updated_at:'2026-11-28T00:00:00Z',deleted_at:null});
  const url=new URL('https://stage.example/api/pdf-studio/recognition-samples/s1');
  const res=await handlePdfStudioApi(request('DELETE',url.pathname),db,url,owner);
  expect(res.status).toBe(204);expect(db.samples[0].deleted_at).toBeTruthy();expect(db.audits[0].action).toBe('delete');
 });
 it('rejects invalid roles, cross-origin writes, invalid feature payloads and page count mismatch',async()=>{
  const db=new FakeD1(),url=new URL('https://stage.example/api/pdf-studio/recognition-samples');
  const input={documentType:'بارنامه',sampleName:'A',sourceFilename:'a.pdf',sourceMimeType:'application/pdf',sampleHash:'d'.repeat(64),pageCount:1,features};
  expect((await handlePdfStudioApi(request('POST',url.pathname,input),db,url,{...owner,role:'client'})).status).toBe(403);
  expect((await handlePdfStudioApi(request('POST',url.pathname,input,'https://evil.example'),db,url,owner)).status).toBe(403);
  expect((await handlePdfStudioApi(request('POST',url.pathname,{...input,pageCount:2}),db,url,owner)).status).toBe(422);
  const invalidFeatures = {
    ...features,
    pages: [{
      ...features.pages[0],
      anchors: [{ token: 'bad', x: 2, y: 0, weight: 1 }],
    }],
  };
  const invalidFeatureResponse = await handlePdfStudioApi(
    request('POST', url.pathname, { ...input, features: invalidFeatures }),
    db,
    url,
    owner,
  );
  expect(invalidFeatureResponse.status).toBe(422);
  expect(db.samples).toHaveLength(0);
 });
});
