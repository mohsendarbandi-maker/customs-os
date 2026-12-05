import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const page = fs.readFileSync(path.resolve(__dirname, '../src/features/chat/ChatPage.tsx'), 'utf8');
const api = fs.readFileSync(path.resolve(__dirname, '../src/features/chat/api.ts'), 'utf8');

describe('chat refresh polling', () => {
  it('polls conversations and messages every five seconds with single-flight guards', () => {
    expect(page).toContain('conversationRefreshInFlight');
    expect(page).toContain('messagesRefreshInFlight');
    expect(page).toContain('window.setInterval');
    expect(page).toContain('CHAT_POLL_INTERVAL_MS');
    expect(api).toContain('CHAT_POLL_INTERVAL_MS = 5000');
    expect(page).toContain('getChatConversations');
    expect(page).toContain('getChatMessages');
  });

  it('does not use legacy realtime listeners or online-event message bridges', () => {
    expect(page).not.toContain("addEventListener('online'");
    expect(page).not.toContain("addEventListener('visibilitychange'");
    expect(page).not.toContain('channel(');
    expect(page).not.toContain('customs-os:chat-new-message');
  });
});
