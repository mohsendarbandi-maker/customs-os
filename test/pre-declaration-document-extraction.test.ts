import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'src/pages/PreDeclarationPage.tsx'),'utf8');
const api=fs.readFileSync(path.join(root,'src/lib/cloudflareShipmentCustomsData.ts'),'utf8');
const worker=fs.readFileSync(path.join(root,'worker/shipment-customs-data-api.ts'),'utf8');

describe('stage 2 pre-declaration D1 migration boundary',()=>{
  it('uses the same-origin Cloudflare data API and does not read legacy storage',()=>{
    expect(source).not.toMatch(/supabase|@supabase/i);
    expect(source).not.toContain('storage_backend');
    expect(source).not.toContain('processDocs');
    expect(source).toContain('cloudflareShipmentCustomsDataApi.get');
    expect(source).toContain('cloudflareShipmentCustomsDataApi.save');
    expect(api).toContain('/api/shipments/');
    expect(worker).toContain('shipment_customs_data');
    expect(worker).toContain('organization_id');
  });

  it('keeps automated document text extraction explicitly out of scope until a D1 extraction service exists',()=>{
    expect(source).not.toContain('extractDocumentText');
    expect(source).not.toContain('processDocs');
    expect(source).toContain('استخراج خودکار متن اسناد هنوز به سرویس D1 منتقل نشده');
    expect(source).toContain('شماره پروفرما');
    expect(source).toContain('شماره اینویس');
    expect(source).toContain('تاریخ پروفرما (میلادی)');
    expect(source).toContain('تاریخ اینویس (میلادی)');
  });
});
