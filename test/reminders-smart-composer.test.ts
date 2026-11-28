import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const page=fs.readFileSync(path.join(root,'src/features/reminders/RemindersPage.tsx'),'utf8');
const css=fs.readFileSync(path.join(root,'src/responsive.css'),'utf8');
describe('reminders composer migration boundary',()=>{
 it('does not expose a composer overlay until reminder mutations are available in D1',()=>{
  expect(page).toContain('CloudflareTransferNotice');
  expect(page).not.toContain('setComposerOpen');
  expect(page).not.toContain('create_operational_reminder');
 });
 it('keeps responsive composer style definitions for reuse after the Cloudflare API arrives',()=>{
  expect(css).toContain('.reminders-app-standalone .reminders-composebar');
 });
});
