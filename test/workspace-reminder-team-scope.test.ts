import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminder team-scope migration boundary',()=>{
 it('does not display organization reminders until tenant-scoped D1 reads and writes exist',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).toContain('CloudflareTransferNotice');
  expect(page).toContain('API سازمانی');
  expect(page).not.toContain('supabase');
  expect(page).not.toContain('organization_id');
 });
 it('keeps the unresolved assignee lookup inert rather than searching other organizations',()=>{
  const core=read('src/features/reminders/reminderCore.ts');
  expect(core).toContain('export async function resolveAssignee');
  expect(core).toContain('return null;');
  expect(core).not.toContain('supabase');
 });
});
