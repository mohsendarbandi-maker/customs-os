import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const styles = read('src/styles/chat-reminders-cohesion.css');
const reminders = read('src/features/reminders/RemindersPage.tsx');
const chatPage = read('src/features/chat/ChatPage.tsx');
const logo = read('src/features/chat/ChatBrandLogo.tsx');
const main = read('src/main.tsx');
const appShell = read('src/components/AppShell.tsx');
const aiWorkspace = read('src/components/AIWorkspace.tsx');
const aiStyles = read('src/styles/ai-workspace.css');
const disabledServiceMarker = ['sup', 'abase'].join('');

describe('chat and reminders Cloudflare transfer boundary', () => {
  it('keeps the existing visual cohesion styles available', () => {
    expect(main).toContain("import './styles/chat-reminders-cohesion.css';");
    expect(styles).toContain('background: transparent !important');
    expect(styles).toContain('.chat-message-actions-menu');
    expect(styles).toContain('.reminders-app-standalone .reminders-calendar-today');
  });

  it('renders the authenticated D1 text-chat interface without restoring legacy services', () => {
    const chatApi = read('src/features/chat/api.ts');
    expect(chatPage).toContain('sendChatTextMessage');
    expect(chatPage).toContain('CHAT_POLL_INTERVAL_MS');
    expect(chatPage).not.toContain('CloudflareTransferNotice');
    expect(chatApi).toContain('/api/chat/conversations');
    expect(reminders).toContain('cloudflareRemindersApi');
    expect(reminders).toContain('reminders-app-standalone');
    expect(chatPage).not.toContain(disabledServiceMarker);
    expect(chatApi).not.toContain(disabledServiceMarker);
    expect(reminders).not.toContain(disabledServiceMarker);
  });

  it('does not make the app shell call the retired assistant or messaging backend', () => {
    expect(appShell).toContain("!location.pathname.startsWith('/chat') && <AIWorkspace pageContext={location.pathname + location.search} />");
    expect(aiWorkspace).toContain('generateWithCloudflareAi');
    expect(aiWorkspace).toContain('ai-chat-panel');
    expect(aiWorkspace).toContain('اعمال موارد انتخاب‌شده در فرم');
    expect(aiWorkspace).not.toContain(disabledServiceMarker);
    expect(aiStyles).toContain('.ai-launcher');
    expect(aiStyles).toContain('var(--primary)');
  });

  it('keeps the existing chat brand mark aligned with the site primary color', () => {
    expect(logo).toContain('var(--primary)');
    expect(logo).not.toContain('#0b7ea4');
    expect(logo).not.toContain('#075a78');
  });
});
