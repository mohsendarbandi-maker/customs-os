import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminders Cloudflare migration boundary',()=>{
 it('keeps the reminders route but gates the feature behind a clear transfer notice',()=>{
  expect(read('src/App.tsx')).toContain('RemindersPage');
  expect(read('src/features/reminders/RemindersPage.tsx')).toContain('CloudflareTransferNotice');
  expect(read('src/features/reminders/RemindersPage.tsx')).toContain('در حال انتقال به Cloudflare');
 });
 it('does not call legacy table or RPC APIs from the active reminders screen',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).not.toContain('supabase');
  expect(page).not.toContain('operational_reminders');
  expect(page).not.toContain('create_operational_reminder');
 });
 it('does not expose a fabricated D1 reminders endpoint in the Worker',()=>{
  const worker=read('worker/index.ts');
  expect(worker).not.toContain("url.pathname === '/api/reminders'");
 });
});
