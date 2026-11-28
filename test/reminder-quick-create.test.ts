import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder quick-create migration boundary',()=>{
 it('does not create an operational reminder until the tenant-scoped D1 write API exists',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).toContain('CloudflareTransferNotice');
  expect(page).not.toContain('rpcWithOfflineQueue');
  expect(page).not.toContain('create_operational_reminder');
 });
 it('disables the add-reminder affordance instead of implying a successful save',()=>{
  const button=read('src/features/reminders/AddReminderButton.tsx');
  expect(button).toContain('disabled');
  expect(button).toContain('یادآور در حال انتقال');
  expect(button).not.toContain('create_operational_reminder');
 });
});
