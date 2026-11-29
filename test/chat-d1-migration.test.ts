import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const sql=fs.readFileSync(path.resolve(__dirname,'../supabase/migrations-cloudflare/0014_chat_text_core.sql'),'utf8');
describe('Cloudflare D1 text-chat migration',()=>{
 it('creates additive tenant-scoped conversation, membership and message tables',()=>{
  for(const table of ['chat_conversations','chat_conversation_members','chat_messages'])expect(sql).toContain('CREATE TABLE IF NOT EXISTS '+table);
  expect(sql).toContain('organization_id TEXT NOT NULL');
  expect(sql).toContain('UNIQUE (conversation_id,user_id)');
  expect(sql).toContain("CHECK (message_type = 'text')");
  expect(sql).toContain('ON DELETE RESTRICT');
  expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
  expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
  expect(sql).not.toMatch(/\bUPDATE\s+\w+\s+SET\b/i);
 });
 it('does not create attachment, voice, push or realtime storage',()=>{
  expect(sql).not.toMatch(/CREATE TABLE[^;]*(attachment|push|realtime|voice)/i);
 });
});
