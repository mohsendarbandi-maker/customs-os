import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const page=fs.readFileSync(path.join(root,'src/features/reminders/RemindersPage.tsx'),'utf8');
const css=fs.readFileSync(path.join(root,'src/responsive.css'),'utf8');
describe('reminders composer migration boundary',()=>{
 it('provides an inline D1-backed reminder editor without legacy RPC or fake success',()=>{
  expect(page).toContain('cloudflareRemindersApi.create');
  expect(page).toContain('cloudflareRemindersApi.update');
  expect(page).not.toContain('setComposerOpen');
  expect(page).not.toContain('create_operational_reminder');
  expect(page).toContain('در حال ذخیره در D1');
 });
 it('keeps responsive composer style definitions for reuse after the Cloudflare API arrives',()=>{
  expect(css).toContain('.reminders-app-standalone .reminders-composebar');
 });
});
