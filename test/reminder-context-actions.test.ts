import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder contextual action migration boundary',()=>{
 it('disables the global reminder quick action while the reminder route is in transfer mode',()=>{
  const shell=read('src/components/AppShell.tsx');
  expect(shell).toContain("disabled={location.pathname.startsWith('/reminders') || location.pathname.startsWith('/chat')}");
  expect(shell).toContain("go('/reminders')");
 });
 it('does not listen for the retired compose event and persists drafts on page lifecycle events',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).toContain('cloudflareRemindersApi.create');
  expect(page).not.toContain('customs-os:reminder-compose');
  expect(page).toContain("window.addEventListener('pagehide',persistNow)");
  expect(page).toContain("document.addEventListener('visibilitychange',persistWhenHidden)");
 });
});
