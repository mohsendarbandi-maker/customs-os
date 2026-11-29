import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const page=fs.readFileSync(path.resolve(__dirname,'../src/features/reminders/RemindersPage.tsx'),'utf8');
const core=fs.readFileSync(path.resolve(__dirname,'../src/features/reminders/reminderCore.ts'),'utf8');
describe('reminder source navigation migration boundary',()=>{
 it('does not show linked-source navigation while reminder relationship APIs are pending',()=>{
  expect(page).toContain('cloudflareRemindersApi');
  expect(fs.readFileSync(path.resolve(__dirname,'../worker/reminders-api.ts'),'utf8')).toContain('resolveLink');
  expect(page).not.toContain('رفتن به مورد مرتبط');
  expect(page).not.toContain('navigate(');
 });
 it('keeps link and assignee resolvers inert until a D1 lookup API is available',()=>{
  expect(core).toContain('export async function resolveLink');
  expect(core).toContain('export async function resolveAssignee');
  expect(core).toContain('return null;');
  expect(core).not.toContain('supabase');
 });
});
