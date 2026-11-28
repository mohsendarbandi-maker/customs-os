import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(path.resolve(__dirname, '../src/pages/PreDeclarationPage.tsx'), 'utf8');

describe('stage 2 document extraction migration boundary', () => {
  it('does not call Supabase or attempt to read legacy document storage', () => {
    expect(source).not.toContain('supabase');
    expect(source).not.toContain('storage_backend');
    expect(source).not.toContain('processDocs');
    expect(source).toContain('CloudflareTransferNotice');
    expect(source).toContain('title="مرحله قبل از اظهار"');
  });

  it('keeps the stage disabled until a D1 pre-declaration and document extraction API exists', () => {
    expect(source).toContain('CloudflareTransferNotice');
    expect(source).not.toContain('extractDocumentText');
    expect(source).not.toContain('shipment_customs_data');
  });
});
