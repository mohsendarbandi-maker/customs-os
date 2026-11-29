import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder notification transfer boundary',()=>{
 it('does not register or deliver push notifications before the Cloudflare delivery API exists',()=>{
  const push=read('src/features/reminders/push.ts');expect(push).toContain('enablePush = async');
  expect(push).toContain('Promise<boolean> => false');expect(push).not.toContain('upsert_push_subscription');
  expect(push).not.toContain('navigator.serviceWorker.ready');
 });
 it('shows the transfer notice instead of claiming reminders were sent or completed',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).not.toContain('CloudflareTransferNotice');expect(page).toContain('اعلان Push');expect(page).toContain('فعال نیست');expect(page).not.toContain('ارسال شد');
 });
});
