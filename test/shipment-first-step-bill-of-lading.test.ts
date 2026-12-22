import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/ShipmentFirstPage.tsx'), 'utf8');
const upload = fs.readFileSync(path.resolve(__dirname, '../src/lib/cloudflareFileManager.ts'), 'utf8');

describe('stage 1 bill-of-lading opt-in integration', () => {
  it('keeps the automatic labeling feature disabled unless its build flag is explicitly true', () => {
    expect(source).toContain("profile?.role==='owner'&&isCloudflareD1AuthHost()");
    expect(source).toContain("params.get('flag')");
    expect(source).toContain("requestedFlag==='bol-autolabel'");
    expect(source).not.toContain('VITE_FEATURE_SHIPMENT_BILL_OF_LADING_AUTOLABEL');
    expect(source).toContain('BILL_OF_LADING_AUTOLABEL_ENABLED&&isCloudflareD1AuthHost()');
  });

  it('runs AI extraction after the file is selected through the bill-of-lading selector', () => {
    expect(source).toContain('if(next&&aiProviderChosen)extractBillOfLadingRef.current(next)');
    expect(source).toContain('if(autoSelectedDocument&&aiProviderChosen)extractBillOfLadingRef.current(autoSelectedDocument)');
    expect(source).toContain('if(!billOfLadingAutoLabelEnabled)setSelectedBillOfLadingId(previous=>previous||id)');
    expect(source).toContain('const extractSelectedBillOfLading=async(targetDocument?:PendingShipmentDocument,providerOverride?:');
  });

  it('does not send a document to AI until the user explicitly chooses a provider', () => {
    expect(source).toContain("[aiProviderChosen,setAiProviderChosen]=useState(false)");
    expect(source).toContain("if(autoSelectedDocument&&aiProviderChosen)extractBillOfLadingRef.current(autoSelectedDocument)");
    expect(source).toContain("extractBillOfLadingRef.current(selectedDocument,provider)");
    expect(source).toContain("billOfLadingAutoLabelEnabled&&!aiProviderChosen");
    expect(source).toContain("setAiProviderChosen(true)");
  });

  it('sends the separate display name while preserving the original File name', () => {
    expect(source).toContain('const documentName=staged.displayName.trim()||staged.name');
    expect(source).toContain('billOfLadingPreviousDisplayName:item.billOfLadingPreviousDisplayName');
    expect(upload).toContain("'X-File-Name': encodeURIComponent(file.name)");
  });
});
