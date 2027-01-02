import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');
const upload = fs.readFileSync(path.resolve(__dirname, '../src/lib/cloudflareFileManager.ts'), 'utf8');

describe('stage 1 bill-of-lading opt-in integration', () => {
  it('keeps automatic analysis disabled by default and exposes the owner-only switch on the Cloudflare host', () => {
    expect(source).toContain("profile?.role==='owner'&&isCloudflareD1AuthHost()");
    expect(source).toContain("params.get('flag')");
    expect(source).toContain("requestedFlag==='bol-autolabel'");
    expect(source).not.toContain('VITE_FEATURE_SHIPMENT_BILL_OF_LADING_AUTOLABEL');
    expect(source).toContain('isBillOfLadingFlagOwner&&ownerRuntimeBillOfLadingEnabled');
    expect(source).toContain('isBillOfLadingFlagOwner&&<div');
  });

  it('shows page selection for a multi-page PDF and keeps the original as a separate source', () => {
    expect(source).toContain('openShipmentPdfPageSelection(selectedDocument)');
    expect(source).toContain('createBillOfLadingPagesPdf(source.file,chosenPages)');
    expect(source).toContain('isOriginalSource:true');
    expect(source).toContain('فایل اصلی دست‌نخورده می‌ماند');
  });

  it('runs AI extraction after the file is selected through the bill-of-lading selector', () => {
    expect(source).toContain('if(next&&billOfLadingAutoLabelEnabled&&aiProviderChosen){setMessage(');
    expect(source).toContain('if(shouldSelectAsBillOfLading&&billOfLadingAutoLabelEnabled&&aiProviderChosen){');
    expect(source).toContain('const shouldSelectAsBillOfLading=!hasSelectedBillOfLading');
    expect(source).toContain('const extractSelectedBillOfLading=async(targetDocument?:PendingShipmentDocument,providerOverride?:');
  });

  it('does not send a document to AI until the user explicitly chooses a provider', () => {
    expect(source).toContain("[aiProviderChosen,setAiProviderChosen]=useState(false)");
    expect(source).toContain("if(shouldSelectAsBillOfLading&&billOfLadingAutoLabelEnabled&&aiProviderChosen){");
    expect(source).toContain("extractBillOfLadingRef.current(selectedDocument,provider)");
    expect(source).toContain("!aiProviderChosen");
    expect(source).toContain("setAiProviderChosen(true)");
  });

  it('sends the separate display name while preserving the original File name', () => {
    expect(source).toContain('const documentName=staged.displayName.trim()||staged.name');
    expect(source).toContain('billOfLadingPreviousDisplayName:item.billOfLadingPreviousDisplayName');
    expect(upload).toContain("'X-File-Name': encodeURIComponent(file.name)");
  });
});
