import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder mobile action migration boundary',()=>{
 it('uses the D1-backed inline form and surfaces errors for linked reminder writes',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');const button=read('src/features/reminders/AddReminderButton.tsx');
  expect(page).toContain('cloudflareRemindersApi.create');expect(button).toContain('cloudflareRemindersApi.create');
  expect(button).toContain('role="alert"');expect(button).toContain('ثبت یادآور انجام نشد');expect(page).not.toContain('setComposerOpen');
 });
 it('keeps the reminder bottom-navigation destination discoverable',()=>{
  expect(read('src/components/AppShell.tsx')).toContain("go('/reminders')");
 });
});
