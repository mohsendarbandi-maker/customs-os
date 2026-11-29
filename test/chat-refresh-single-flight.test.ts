import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const page = fs.readFileSync(path.resolve(__dirname, '../src/features/chat/ChatPage.tsx'), 'utf8');

describe('chat refresh migration boundary', () => {
  it('does not mount recurring conversation refresh loops before the D1 chat API is ready', () => {
    expect(page).toContain('CloudflareTransferNotice');
    expect(page).not.toContain('conversationRefreshInFlight');
    expect(page).not.toContain('listOrgConnections');
    expect(page).not.toContain('setInterval');
    expect(page).not.toContain('refresh()');
  });

  it('does not attach per-conversation online or visibility listeners while chat is gated', () => {
    expect(page).toContain('هیچ پیام یا پیوستی ارسال یا حذف نمی‌شود.');
    expect(page).not.toContain("addEventListener('online'");
    expect(page).not.toContain("addEventListener('visibilitychange'");
    expect(page).not.toContain('selectedIdRef');
  });
});
