import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Phase 2 — keyboard-aware chat and reminder workspaces', () => {
  const reminders = read('src/features/reminders/RemindersPage.tsx');
  const chat = read('src/features/chat/ChatPage.tsx');
  const finalMobileLayer = read('src/styles/mobile-route-polish-2026.css');
  const shell = read('src/components/AppShell.tsx');
  const shellCss = read('src/styles/app-shell-grid.css');
  const main = read('src/main.tsx');

  it('keeps reminder creation as an inline, scrollable D1-backed editor', () => {
    expect(reminders).toContain('<form onSubmit={submit}');
    expect(reminders).toContain('cloudflareRemindersApi.create');
    expect(reminders).toContain('reminders-app-standalone');
    expect(reminders).not.toContain('composerOpen');
    expect(reminders).not.toContain('--reminder-visual-height');
  });

  it('constrains the create sheet to the visible viewport and makes its own content scrollable', () => {
    expect(finalMobileLayer).toContain('.reminders-page .reminders-composebar.is-open');
    expect(finalMobileLayer).toContain(':has(.reminders-composebar.is-open) .future-route-stage');
    expect(finalMobileLayer).toContain('animation: none !important;');
    expect(finalMobileLayer).toContain('transform: none !important;');
    expect(finalMobileLayer).toContain('var(--reminder-visual-top, 0px)');
    expect(finalMobileLayer).toContain('height: var(--reminder-visual-height, 100dvh)');
    expect(finalMobileLayer).toContain('max-height: var(--reminder-visual-height, 100dvh)');
    expect(finalMobileLayer).toContain('overflow-y: auto !important');
    expect(finalMobileLayer).toContain('overscroll-behavior: contain !important');
    expect(finalMobileLayer).toContain('position: sticky !important;');
    expect(finalMobileLayer).toContain('.reminders-compose-actions .reminders-submit-button');
  });

  it('keeps reminder creation in the page flow without adding a duplicate floating action', () => {
    expect(reminders).toContain('className="reminders-timeline-actions');
    expect(reminders).toContain('reminders-timeline-screen');
    expect(finalMobileLayer).not.toContain('.reminders-page .reminders-mobile-fab');
    expect(finalMobileLayer).not.toContain('bottom: calc(92px + env(safe-area-inset-bottom))');
  });

  it('renders the D1 text-chat workspace while reminders remain D1-backed', () => {
    expect(chat).toContain('chat-message-area');
    expect(chat).toContain('chat-composer');
    expect(chat).toContain('CHAT_POLL_INTERVAL_MS');
    expect(chat).not.toContain('CloudflareTransferNotice');
    expect(reminders).toContain('cloudflareRemindersApi.create');
    expect(reminders).toContain('reminders-app-standalone');
    expect(shellCss).toContain('.app-shell.is-chat-route .chat-message-area');
    expect(shellCss).toContain('.app-shell.is-chat-route .chat-composer');
  });

  it('keeps the header and in-flow dock in the shared shell during an open chat', () => {
    expect(shell).toContain('window.visualViewport');
    expect(shell).toContain('--chat-visible-height');
    expect(shell).toContain('aria-label="پیمایش اصلی برنامه"');
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('{!isDesktop && <nav className="app-mobile-dock');
    expect(shellCss).toContain('grid-row: 3');
    expect(main.indexOf("import './styles/mobile-route-polish-2026.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/mobile-native-chat-viewport-fix-2026.css';"));
  });
});
