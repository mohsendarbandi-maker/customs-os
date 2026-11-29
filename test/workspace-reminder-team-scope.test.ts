import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder team-scope migration boundary',()=>{
 it('uses organization-scoped D1 reads and explicit team visibility',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx'),api=read('worker/reminders-api.ts');
  expect(page).toContain('cloudflareRemindersApi');expect(page).toContain('profile?.organization_id');
  expect(api).toContain("(visibility='team' OR created_by=?)");
  expect(api).toContain('organization_id=?');expect(api).not.toContain('supabase');
 });
 it('keeps the unresolved assignee lookup inert rather than searching other organizations',()=>{
  const core=read('src/features/reminders/reminderCore.ts');
  expect(core).toContain('export async function resolveAssignee');expect(core).toContain('return null;');
  expect(core).not.toContain('supabase');
 });
});
