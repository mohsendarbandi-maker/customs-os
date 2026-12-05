import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const shell = read('src/components/AppShell.tsx');
const css = read('src/styles/mobile-chat-calendar-fix.css');
const main = read('src/main.tsx');
const chatPage = read('src/features/chat/ChatPage.tsx');
const reminderPage = read('src/features/reminders/RemindersPage.tsx');
const picker = read('src/features/reminders/JalaliDateTimePicker.tsx');
const canonicalDock = read('src/styles/mobile-bottom-anchored-shell-2026.css');

describe('mobile chat and reminders Cloudflare transfer boundaries', () => {
  it('keeps chat route layout rules for the D1 text-chat interface', () => {
    expect(shell).toContain("const isChatRoute = location.pathname.startsWith('/chat');");
    expect(shell).toContain("isChatRoute ? 'is-chat-route' : ''");
    expect(shell).toContain("isChatRoute ? 'is-chat-main' : ''");
    expect(shell).toContain("isChatRoute ? 'is-chat-content' : ''");
    expect(shell).toContain("isChatRoute ? 'is-chat-stage' : ''");
    expect(css).toContain('.app-shell.is-chat-route .app-mobilebar');
    expect(shell).toContain('window.visualViewport');
    expect(css).toContain('var(--chat-visible-height, 100dvh)');
    expect(css).toContain('.app-shell.is-narrow-device.is-chat-route');
    expect(main).toContain("import './styles/mobile-chat-calendar-fix.css';");
    expect(chatPage).toContain('chat-message-area');
    expect(chatPage).toContain('chat-composer');
    expect(chatPage).not.toContain('CloudflareTransferNotice');
  });
  it('keeps the text composer and does not attach legacy custom chat events', () => {
    expect(chatPage).toContain('chat-composer');
    expect(chatPage).toContain('sendChatTextMessage');
    expect(chatPage).not.toContain('customs-os:chat-new-message');
    expect(shell).toContain("disabled={location.pathname.startsWith('/reminders') || location.pathname.startsWith('/chat')}");
  });
  it('keeps the independent Jalali date picker module available for a future D1-backed reminders page', () => {
    expect(picker).toContain('getIranCalendarDayInfo');
    expect(picker).toContain('reminders-calendar-picker-day-gregorian');
    expect(css).toContain('.reminders-calendar-panel');
    expect(reminderPage).toContain('JalaliDateTimePicker');
    expect(reminderPage).toContain('cloudflareRemindersApi.create');
  });
  it('keeps the date-picker stylesheet loaded without making a disabled reminders screen look interactive', () => {
    expect(css).toContain('reminders-calendar-backdrop[role="dialog"]');
    expect(css).toContain('grid-template-columns: repeat(7, minmax(0, 1fr)) !important;');
    expect(css).toContain('-webkit-text-fill-color: var(--text) !important;');
    expect(reminderPage).not.toContain('customs-os:reminder-compose');
    expect(reminderPage).not.toContain('supabase');
  });
  it('does not show an active shipment search picker inside the disabled reminders page', () => {
    expect(reminderPage).not.toContain('reminders-shipment-search-result');
    expect(reminderPage).not.toContain('searchQuickShipments');
    expect(canonicalDock).toContain('.app-mobile-dock.native-bottom-tabs');
  });
});
