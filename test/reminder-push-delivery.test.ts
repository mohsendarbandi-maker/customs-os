import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder push migration boundary',()=>{
 it('does not register or activate browser push before the Cloudflare notification API is available',()=>{
  const push=read('src/features/reminders/push.ts');
  expect(push).toContain('enablePush = async');
  expect(push).toContain('Promise<boolean> => false');
  expect(push).not.toContain('upsert_push_subscription');
  expect(push).not.toContain('navigator.serviceWorker.ready');
 });
 it('gates reminders instead of presenting a successful test notification',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).not.toContain('CloudflareTransferNotice');
  expect(page).toContain('اعلان Push');
  expect(page).toContain('فعال نیست');
 });
});
