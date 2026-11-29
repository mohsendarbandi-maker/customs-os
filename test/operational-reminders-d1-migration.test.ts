import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const sql=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations-cloudflare/0012_operational_reminders.sql'),'utf8');
describe('operational reminders D1 migration',()=>{
 it('creates only additive tenant-scoped schema objects',()=>{
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS operational_reminders');
  expect(sql).toContain('organization_id TEXT NOT NULL');
  expect(sql).toContain('created_by TEXT NOT NULL');
  expect(sql).toContain('operational_reminders_org_client_uuid_idx');
  expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
  expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
  expect(sql).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
 });
});
