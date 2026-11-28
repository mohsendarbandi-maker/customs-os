import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');
const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('Owner Console migration boundary and authorization',()=>{
 it('keeps the owner console route and role gate in the application shell',()=>{
  const app=read('src/App.tsx');
  expect(app).toContain('AdvancedSettingsPage');
  expect(app).toContain('allowedRoles');
  expect(app).toContain("'owner'");
 });
 it('disables the old console until the owner-scoped Cloudflare API is deployed',()=>{
  const page=read('src/pages/AdvancedSettingsPage.tsx');
  expect(page).toContain('CloudflareTransferNotice');
  expect(page).not.toContain('supabase');
  expect(page).not.toMatch(/\.insert\(|\.update\(|\.delete\(/);
 });
 it('routes the generic owner-console action through the same-origin Cloudflare transfer adapter',()=>{
  const client=read('src/lib/ownerConsole.ts');
  expect(client).toContain("invokeEdgeFunction<T>('owner-console'");
  expect(client).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
 });
 it('retains the restrictive archived owner role policies',()=>{
  const migration=read('supabase/migrations/20260929190356_owner_console_full_rbac_patch2.sql');
  expect(migration).toContain('owner');
  expect(migration).toContain('archive');
 });
});
