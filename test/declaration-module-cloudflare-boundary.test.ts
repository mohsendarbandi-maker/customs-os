import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(__dirname,'..');
const read=(relative:string)=>fs.readFileSync(path.join(root,relative),'utf8');

describe('declaration and customs workflow Cloudflare migration boundary',()=>{
  const activePages=[
    'src/pages/PreDeclarationPage.tsx',
    'src/pages/DeclarationRegistrationPage.tsx',
    'src/pages/DeclarationOperationsChecklistPage.tsx',
    'src/pages/ExitPage.tsx',
  ];
  const unportedPages=[
    'src/pages/DeclarationChecklistPage.tsx',
    'src/pages/OperationsPage.tsx',
    'src/pages/PreDeclarationPage.tsx',
    'src/pages/ValuationPage.tsx',
    'src/pages/DutiesCalculationPage.tsx',
    'src/pages/PermitRulesPage.tsx',
  ];

  it('does not ship legacy Supabase reads or writes on active or unported declaration pages',()=>{
    for(const page of [...activePages,...unportedPages]){
      expect(read(page),page).not.toMatch(/supabase|@supabase/i);
    }
  });

  it('connects active operational screens to the authenticated D1 endpoints',()=>{
    const pre=read('src/pages/PreDeclarationPage.tsx');
    const registration=read('src/pages/DeclarationRegistrationPage.tsx');
    const checklist=read('src/pages/DeclarationOperationsChecklistPage.tsx');
    const exit=read('src/pages/ExitPage.tsx');
    expect(pre).toContain('cloudflareShipmentCustomsDataApi.get');
    expect(registration).toContain('cloudflareCustomsDeclarationsApi.get');
    expect(registration).toContain('cloudflareCustomsDeclarationsApi.create');
    expect(registration).toContain('FileManagerFilePicker');
    expect(pre).toContain('cloudflareShipmentCustomsDataApi.save');
    expect(pre).toContain('proformaDate');
    expect(pre).toContain('invoiceDate');
    expect(checklist).toContain('cloudflareDeclarationExitApi.get');
    expect(checklist).toContain('cloudflareDeclarationExitApi.updateChecklistItem');
    expect(checklist).toContain('CustomsDeclarationWorkflow');
    expect(exit).toContain('cloudflareDeclarationExitApi.setExitItem');
    expect(exit).toContain('cloudflareDeclarationExitApi.complete');
  });

  it('keeps only features without a D1 equivalent visibly marked as transferring',()=>{
    for(const page of unportedPages){
      expect(read(page),page).toContain('CloudflareTransferNotice');
    }
    const shared=read('src/components/CloudflareTransferNotice.tsx');
    expect(shared).toContain('در حال انتقال به Cloudflare');
    expect(shared).toContain('موقتاً غیرفعال است');
  });

  it('does not present valuation, duties, or permit-rule mutations as available',()=>{
    for(const page of [
      'src/pages/ValuationPage.tsx',
      'src/pages/DutiesCalculationPage.tsx',
      'src/pages/PermitRulesPage.tsx',
    ]){
      const source=read(page);
      expect(source).not.toMatch(/\.rpc\(|\.insert\(|\.update\(|\.delete\(/);
      expect(source).toContain('موقتاً غیرفعال است');
    }
  });
});
