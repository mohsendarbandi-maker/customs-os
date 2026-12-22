import {describe,expect,it} from 'vitest';
import {handlePdfRecognitionApi,type PdfRecognitionD1Database,type PdfRecognitionD1Statement} from './pdf-recognition-api';

class Statement implements PdfRecognitionD1Statement {
  values: unknown[] = [];
  constructor(readonly sql: string, readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() { return this.db.first<T>(this.sql, this.values); }
  async all<T>() { return this.db.all<T>(this.sql, this.values); }
  async run() { return this.db.run(this.sql, this.values); }
}
class FakeD1 implements PdfRecognitionD1Database {
  rows = new Map<string, any>();
  statements: string[] = [];
  prepare(sql: string) { return new Statement(sql, this); }
  async batch(statements: PdfRecognitionD1Statement[]) { for (const s of statements as Statement[]) this.statements.push(s.sql); return []; }
  first<T>(sql: string, values: unknown[]): T | null {
    if (sql.includes('SELECT id FROM pdf_document_recognition_samples')) {
      return [...this.rows.values()].find(row => row.organization_id === values[0] && row.document_type === values[1] && row.sample_hash === values[2] && row.deleted_at == null) as T || null;
    }
    if (sql.includes('WHERE id=? AND organization_id=?')) {
      const row = this.rows.get(String(values[0]));
      return row && row.organization_id === values[1] ? row as T : null;
    }
    return null;
  }
  all<T>(sql: string, values: unknown[]) {
    if (sql.includes('FROM pdf_document_recognition_samples')) {
      return { results: [...this.rows.values()].filter(row => row.organization_id === values[0] && row.deleted_at == null).map(row => ({...row})) as T[] };
    }
    return { results: [] as T[] };
  }
  run(sql: string, values: unknown[]) {
    this.statements.push(sql);
    if (sql.startsWith('INSERT INTO pdf_document_recognition_samples')) {
      const [id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at] = values;
      this.rows.set(String(id), {id,organization_id,document_type,sample_name,source_filename,source_mime_type,sample_hash,page_count,features_json,created_by,created_at,updated_at,deleted_at:null});
      return {meta:{changes:1}};
    }
    if (sql.startsWith('UPDATE pdf_document_recognition_samples SET sample_name')) {
      const [sample_name,source_filename,source_mime_type,page_count,features_json,updated_at,id,org] = values;
      const row = this.rows.get(String(id));
      if (row && row.organization_id === org) Object.assign(row,{sample_name,source_filename,source_mime_type,page_count,features_json,updated_at});
      return {meta:{changes:1}};
    }
    if (sql.startsWith('UPDATE pdf_document_recognition_samples SET deleted_at')) {
      const [deleted_at,updated_at,id,org] = values;
      const row = this.rows.get(String(id));
      if (!row || row.organization_id !== org || row.deleted_at) return {meta:{changes:0}};
      Object.assign(row,{deleted_at,updated_at});
      return {meta:{changes:1}};
    }
    return {meta:{changes:0}};
  }
}
const profile={id:'user-1',organization_id:'org-1',role:'owner',is_active:true};
const req=(method:string,path:string,body?:unknown,origin='https://app.example')=>new Request('https://app.example'+path,{method,headers:{...(method==='GET'?{}:{origin}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
const input={documentType:'WAREHOUSE_RECEIPT',sampleName:'قبض انبار نمونه',sourceFilename:'receipt.pdf',sourceMimeType:'application/pdf',sampleHash:'a'.repeat(64),pageCount:1,features:{version:1,pages:[{tokens:['قبض','انبار'],anchors:[],numericShapes:[],textLength:2}],fieldMappings:{warehouseReceiptNo:'شماره قبض انبار'}}};
describe('PDF recognition D1 API',()=>{
  it('creates an org-scoped sample with field mappings and features',async()=>{
    const db=new FakeD1(),url=new URL('https://app.example/api/pdf-recognition/samples');
    const response=await handlePdfRecognitionApi(req('POST',url.pathname,input),db,url,profile);
    const body=await response.json() as any;
    expect(response.status).toBe(201);
    expect(body.sample.document_type).toBe('WAREHOUSE_RECEIPT');
    expect(body.sample.features.fieldMappings.warehouseReceiptNo).toBe('شماره قبض انبار');
  });
  it('lists only active samples for the current organization',async()=>{
    const db=new FakeD1();
    await handlePdfRecognitionApi(req('POST','/api/pdf-recognition/samples',input),db,new URL('https://app.example/api/pdf-recognition/samples'),profile);
    const response=await handlePdfRecognitionApi(req('GET','/api/pdf-recognition/samples'),db,new URL('https://app.example/api/pdf-recognition/samples'),profile);
    const body=await response.json() as any;
    expect(body.samples).toHaveLength(1);
  });
  it('soft-deletes a sample and preserves the row for recovery',async()=>{
    const db=new FakeD1();
    await handlePdfRecognitionApi(req('POST','/api/pdf-recognition/samples',input),db,new URL('https://app.example/api/pdf-recognition/samples'),profile);
    const id=[...db.rows.keys()][0];
    const response=await handlePdfRecognitionApi(req('DELETE','/api/pdf-recognition/samples/'+id),db,new URL('https://app.example/api/pdf-recognition/samples/'+id),profile);
    expect(response.status).toBe(200);
    expect(db.rows.get(id).deleted_at).toBeTruthy();
    expect(db.rows.has(id)).toBe(true);
  });
  it('rejects invalid hashes and cross-organization writes',async()=>{
    const db=new FakeD1(),bad={...input,sampleHash:'not-a-hash'};
    const response=await handlePdfRecognitionApi(req('POST','/api/pdf-recognition/samples',bad),db,new URL('https://app.example/api/pdf-recognition/samples'),profile);
    expect(response.status).toBe(422);
    const cross=await handlePdfRecognitionApi(req('POST','/api/pdf-recognition/samples',input,'https://evil.example'),db,new URL('https://app.example/api/pdf-recognition/samples'),profile);
    expect(cross.status).toBe(403);
  });
});
