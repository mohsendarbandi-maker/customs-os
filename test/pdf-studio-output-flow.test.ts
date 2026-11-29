import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('PDF Studio Cloudflare migration boundary',()=>{
 it('loads real D1 file metadata, downloads Telegram-backed binaries and hands outputs to File Manager',()=>{
  const page=read('src/pages/PdfStudioPage.tsx');
  expect(page).toContain('cloudflarePdfStudioApi.listFiles');
  expect(page).toContain('downloadCloudflareFileManagerFile');
  expect(page).toContain('createAppFileTransfer');
  expect(page).toContain('consumeAppFileTransfer');
  expect(page).not.toMatch(/supabase|storage\.from|downloadTelegramArchivedFile/);
 });
 it('keeps the unified File Manager on its authenticated Cloudflare adapter',()=>{
  const fileManager=read('src/pages/FileManagerPage.tsx');
  expect(fileManager).toContain('cloudflareFileManager');
  expect(fileManager).toContain('uploadCloudflareFileManagerFile');
  expect(fileManager).not.toContain('supabase');
 });
});
