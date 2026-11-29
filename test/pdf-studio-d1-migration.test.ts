import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const sql=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations-cloudflare/0013_pdf_studio_recognition_samples.sql'),'utf8');
describe('PDF Studio recognition D1 migration',()=>{
 it('stores derived features only and creates organization-scoped indexes without modifying archive rows',()=>{
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS pdf_document_recognition_samples');
  expect(sql).toContain('features_json TEXT NOT NULL CHECK (json_valid(features_json))');
  expect(sql).toContain('sample_hash TEXT NOT NULL');
  expect(sql).toContain('organization_id TEXT NOT NULL');
  expect(sql).toContain('pdf_document_recognition_samples_org_type_hash_idx');
  expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
  expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
  expect(sql).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
 });
});
