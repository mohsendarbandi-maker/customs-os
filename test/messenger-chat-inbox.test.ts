import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Telegram and Bale inbox in the organization chat area', () => {
  const gateway = read('supabase/functions/messenger-gateway/index.ts');
  const panel = read('src/features/chat/MessengerInboxPanel.tsx');
  const chatPage = read('src/features/chat/ChatPage.tsx');

  it('discovers private Telegram and Bale bot chats without enabling them automatically', () => {
    expect(gateway).toContain('PRIVATE_CHAT_DISCOVERY_SAVE_FAILED');
    expect(gateway).toContain('if(media&&chat.conversation_id){');
    expect(gateway).toContain('purpose:"inbox",display_name:displayName,enabled:false');
  });

  it('allows a standalone inbox mapping without linking it to a legacy internal conversation', () => {
    expect(gateway).toContain('if(["shipment_notifications","shipment"].includes(purpose)&&!validId(conversationId||""))');
  });

  it('filters message history by organization, connection, and external chat', () => {
    expect(gateway).toContain('query=query.eq("external_chat_id",chatId)');
    expect(gateway).toContain('query=query.eq("connection_id",connectionId)');
    expect(gateway).toContain('messages:(data||[]).reverse()');
  });

  it('keeps archive and daily-report destinations out of the inbox and sends replies through the existing gateway', () => {
    expect(panel).toContain("chat.purpose==='inbox'");
    expect(panel).toContain("['telegram','bale'].includes(c.platform)");
    expect(panel).toContain("'/api/messenger/messages'");
    expect(panel).toContain("purpose:'inbox',conversationId:null,enabled:true");
    expect(panel).not.toContain("purpose==='file_archive'");
    expect(panel).not.toContain("purpose==='daily_report'");
  });

  it('exposes the messenger inbox from the ChatPage without replacing internal conversations', () => {
    expect(chatPage).toContain('MessengerInboxPanel');
    expect(chatPage).toContain("messengers:'بله و تلگرام'");
    expect(chatPage).toContain("folder==='messengers'");
    expect(chatPage).toContain('<MessengerInboxPanel embedded');
  });
});
