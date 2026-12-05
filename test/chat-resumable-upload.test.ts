import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('chat attachment migration boundary', () => {
  const api = read('src/features/chat/api.ts');
  const page = read('src/features/chat/ChatPage.tsx');

  it('keeps the D1 chat text-only and does not expose resumable attachment uploads', () => {
    expect(page).toContain('sendChatTextMessage');
    expect(page).toContain('CHAT_POLL_INTERVAL_MS');
    expect(page).not.toContain('CloudflareTransferNotice');
    expect(api).not.toContain('TUS_THRESHOLD_BYTES');
    expect(api).not.toContain('supabase.storage');
    expect(api).not.toContain('/storage/v1/upload/resumable');
  });

  it('does not expose upload progress or cleanup controls while chat attachments are gated', () => {
    expect(page).not.toContain('type="file"');
    expect(page).not.toContain('attachmentProgress');
    expect(api).not.toContain('Upload-Offset');
    expect(api).not.toContain('storage.from');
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
