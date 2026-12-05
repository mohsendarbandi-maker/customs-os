import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Cloudflare chat migration boundary', () => {
  const page = read('src/features/chat/ChatPage.tsx');
  const api = read('src/features/chat/api.ts');
  const queue = read('src/lib/offlineQueue.ts');

  it('enables text messages without enabling file attachments', () => {
    expect(page).toContain('sendChatTextMessage');
    expect(page).toContain('chat-composer');
    expect(page).not.toContain('CloudflareTransferNotice');
    expect(page).not.toContain('type="file"');
    expect(api).toContain('/api/chat/conversations');
    expect(api).not.toContain('supabase');
  });

  it('does not expose stale chat history or signed attachment URL caching', () => {
    expect(page).not.toContain('readOfflineQueryCache');
    expect(page).not.toContain('saveOfflineQueryCache');
    expect(page).not.toContain('signedUrl');
    expect(api).not.toContain('chat_attachments');
  });

  it('does not expose message forwarding until the authenticated Cloudflare chat API is ready', () => {
    expect(page).not.toContain('forwardChatMessage');
    expect(api).not.toContain('forwardChatMessage');
    expect(api).not.toContain('supabase.rpc');
    expect(queue).toContain('CLOUDFLARE_TRANSFER_IN_PROGRESS');
  });
});
