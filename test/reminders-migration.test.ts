import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(__dirname,'..');const read=(p:string)=>fs.readFileSync(path.join(root,p),'utf8');
describe('reminders Cloudflare migration boundary',()=>{
 it('connects the reminders route to the authenticated D1-backed workspace',()=>{
  expect(read('src/App.tsx')).toContain('RemindersPage');
  const app=read('src/App.tsx');
  const readyRoutes=app.slice(app.indexOf('const CLOUDFLARE_D1_READY_ROUTES'),app.indexOf(']);',app.indexOf('const CLOUDFLARE_D1_READY_ROUTES')));
  expect(readyRoutes).toContain("'/reminders'");
  expect(read('src/features/reminders/RemindersPage.tsx')).toContain('cloudflareRemindersApi');
  expect(read('worker/migration-staging.ts')).toContain('handleRemindersApi');
  expect(read('supabase/migrations-cloudflare/0012_operational_reminders.sql')).toContain('CREATE TABLE IF NOT EXISTS operational_reminders');
 });
 it('does not call legacy table or RPC APIs from the active reminders screen',()=>{
  const page=read('src/features/reminders/RemindersPage.tsx');
  expect(page).not.toContain('supabase');expect(page).not.toContain('operational_reminders');expect(page).not.toContain('create_operational_reminder');
 });
 it('guards D1 reminder endpoints with session, same-origin and tenant-scoped API checks',()=>{
  const worker=read('worker/migration-staging.ts'),api=read('worker/reminders-api.ts');
  expect(worker).toContain("url.pathname === '/api/reminders'");
  expect(worker).toContain('handleRemindersApi(request, env.MIGRATION_DB, url, profile)');
  expect(api).toContain('ORIGIN_FORBIDDEN');
  expect(api).toContain('organization_id=?');
  expect(api).toContain('customs_os_audit_events');
 });
});
