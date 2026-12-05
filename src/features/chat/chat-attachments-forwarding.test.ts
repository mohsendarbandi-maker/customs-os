import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const page = read('ChatPage.tsx');
const api = read('api.ts');
const disabledServiceMarker = ['sup', 'abase'].join('');

describe('Cloudflare D1 text chat boundary', () => {
  it('enables authenticated text conversations while keeping attachments and forwarding out of scope', () => {
    expect(page).toContain('sendChatTextMessage');
    expect(page).toContain('getChatMessages');
    expect(page).toContain('CHAT_POLL_INTERVAL_MS');
    expect(page).not.toContain('CloudflareTransferNotice');
    expect(page).not.toContain('type="file"');
    expect(api).toContain('/api/chat/users');
    expect(api).toContain('/api/chat/conversations');
    expect(api).not.toContain(disabledServiceMarker);
    expect(page).not.toContain(disabledServiceMarker);
  });
});
