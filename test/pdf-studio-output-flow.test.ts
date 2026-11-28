import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('PDF Studio Cloudflare migration boundary',()=>{
 it('gates PDF Studio until file selection, download and output persistence are fully integrated',()=>{
  const page=read('src/pages/PdfStudioPage.tsx');
  expect(page).toContain('CloudflareTransferNotice');
  expect(page).toContain('استودیوی PDF');
  expect(page).toContain('موقتاً غیرفعال است');
  expect(page).not.toMatch(/supabase|storage\.from|downloadBlob|queueOutputs|createPdfBytes/);
 });
 it('keeps the unified File Manager on its authenticated Cloudflare adapter',()=>{
  const fileManager=read('src/pages/FileManagerPage.tsx');
  expect(fileManager).toContain('cloudflareFileManager');
  expect(fileManager).toContain('uploadCloudflareFileManagerFile');
  expect(fileManager).not.toContain('supabase');
 });
});
