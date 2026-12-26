import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('D1 text-only chat does not use legacy Supabase Storage', () => {
  const api = read('src/features/chat/api.ts');

  it('fails closed for file attachments until a native D1 Telegram archive route exists', () => {
    expect(api).toContain('ارسال پیوست چت هنوز به آرشیو بومی Cloudflare/تلگرام منتقل نشده است');
    expect(api).not.toContain('VITE_SUPABASE_URL');
    expect(api).not.toContain('VITE_SUPABASE_ANON_KEY');
    expect(api).not.toContain('/storage/v1/upload/resumable');
  });

  it('keeps the D1 chat API available for text conversations', () => {
    expect(api).toContain('/api/chat/v2');
    expect(api).toContain('isD1ChatEnabled()');
  });
});

describe('chat attachment scanning is disabled', () => {
  const migration = read('supabase/migrations/20261026010000_disable_chat_attachment_scanning.sql');
  const scanner = read('supabase/functions/scan-chat-file/index.ts');

  it('removes the database scan triggers and scheduled scanner, defaulting new attachments to available', () => {
    expect(migration).toContain('drop trigger if exists trg_chat_attachment_scan');
    expect(migration).toContain('drop trigger if exists trg_chat_attachment_security_prepare');
    expect(migration).toContain("alter column security_status set default 'clean'");
    expect(migration).toContain("cron.unschedule");
    expect(migration).toContain('chat_files_insert_direct');
    expect(migration).toContain("'^'||v_org::text||'/'||p_conversation_id::text");
  });

  it('keeps the scan edge endpoint inert so residual invocations cannot inspect or block files', () => {
    expect(scanner).toContain('enabled:false');
    expect(scanner).not.toContain('scan(b,a.original_name,a.mime_type)');
    expect(scanner).not.toContain('.move(quarantinePath,finalPath)');
    expect(scanner).not.toContain("from('chat-files').download");
  });
});
