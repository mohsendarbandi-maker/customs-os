import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder mobile action migration boundary',()=>{
 it('does not render a working create button or form before the D1 write API exists',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  const button=read('src/features/reminders/AddReminderButton.tsx');
  expect(page).toContain('CloudflareTransferNotice');
  expect(button).toContain('disabled');
  expect(button).toContain('یادآور در حال انتقال');
  expect(page).not.toContain('setComposerOpen');
 });
 it('keeps the reminder bottom-navigation destination discoverable',()=>{
  const shell=read('src/components/AppShell.tsx');
  expect(shell).toContain("go('/reminders')");
 });
});
