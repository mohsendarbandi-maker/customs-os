import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const read=(p:string)=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
describe('shipment and PDF Studio separation',()=>{
 it('keeps shipment registration independent from gated PDF editing',()=>{
  const shipment=read('src/pages/ShipmentFirstPage.tsx');
  const studio=read('src/pages/PdfStudioPage.tsx');
  expect(shipment).not.toContain('supabase');
  expect(studio).toContain('CloudflareTransferNotice');
  expect(studio).toContain('موقتاً غیرفعال است');
 });
 it('keeps shipment and file metadata APIs available independently of PDF editing',()=>{
  const shipmentApi=read('src/lib/cloudflareShipments.ts');
  const fileApi=read('src/lib/cloudflareFileManager.ts');
  expect(shipmentApi).toContain('/api/shipments');
  expect(fileApi).toContain('/api/file-manager');
  expect(fileApi).toContain('downloadCloudflareFileManagerFile');
 });
});
