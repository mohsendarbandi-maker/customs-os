import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Customs OS shared tablet/mobile viewport', () => {
  const main = read('src/main.tsx');
  const shell = read('src/components/AppShell.tsx');
  const production = read('src/styles/native-mobile-production.css');
  const shellCss = read('src/styles/app-shell-grid.css');
  const reminders = read('src/features/reminders/RemindersPage.tsx');
  const chat = read('src/features/chat/ChatPage.tsx');
  const dockTokens = read('src/styles/mobile-bottom-anchored-shell-2026.css');

  it('loads the shared scroll and theme contracts after legacy presentation styles', () => {
    expect(main.indexOf("import './styles/app-theme.css';")).toBeGreaterThan(main.indexOf("import './styles/native-mobile-production.css';"));
    expect(main.indexOf("import './styles/app-shell-grid.css';")).toBeGreaterThan(main.indexOf("import './styles/app-theme.css';"));
  });

  it('uses a three-row grid and one vertical scroll owner', () => {
    expect(shellCss).toContain('display: grid !important');
    expect(shellCss).toContain('minmax(0, 1fr)');
    expect(shellCss).toContain('height: 100vh !important');
    expect(shellCss).toContain('height: 100dvh !important');
    expect(shellCss).toContain('grid-row: 1');
    expect(shellCss).toContain('grid-row: 2');
    expect(shellCss).toContain('grid-row: 3');
    expect(shellCss).toContain('min-height: 0 !important');
    expect(shellCss).toContain('overflow-y: auto !important');
    expect(shellCss).toContain('touch-action: pan-x pan-y !important');
    expect(shellCss).toContain('-webkit-overflow-scrolling: touch !important');
    expect(production).not.toContain('overflow: hidden !important;\n    overscroll-behavior: none !important');
    expect(production).not.toContain('.app-shell.is-touch-layout {');
    expect(production).not.toContain('.app-shell.is-touch-layout .app-content {');
    expect(read('src/styles/mobile-native-unified-2026.css')).toContain('.app-shell.is-touch-layout .reminders-page.reminders-app-standalone');
  });

  it('keeps the dock in-flow and removes the old body portal and iOS-only height extension', () => {
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('{!isDesktop && <nav className="app-mobile-dock');
    expect(dockTokens).not.toContain('position: fixed');
    expect(dockTokens).not.toContain('height: calc(100dvh + var(--cos-tab-safe-area))');
    expect(shellCss).toContain('.app-mobile-dock.native-bottom-tabs');
  });

  it('reserves the safe area in header and dock and uses measured keyboard viewport when focused', () => {
    expect(shellCss).toContain('env(safe-area-inset-top, 0px)');
    expect(shellCss).toContain('env(safe-area-inset-bottom, 0px)');
    expect(shell).toContain('window.visualViewport');
    expect(shell).toContain('is-mobile-keyboard-open');
    expect(shellCss).toContain('--mobile-visible-viewport-height');
  });

  it('keeps horizontal tables independently scrollable without suppressing vertical pan', () => {
    expect(shellCss).toContain('overflow-x: auto !important');
    expect(shellCss).toContain('touch-action: pan-x pan-y !important');
    expect(shellCss).toContain('.overflow-x-auto');
    expect(shellCss).toContain('[data-horizontal-scroll]');
  });

  it('does not re-enable document scrolling for reminders or add a second navigation bar', () => {
    expect(reminders).toContain('className="reminders-page reminders-app-standalone');
    expect(production).not.toContain('html:has(.reminders-app-standalone)');
    expect(read('src/styles/mobile-polish.css')).not.toContain('html:has(.reminders-app-standalone)');
    expect(reminders).not.toContain('<nav className="reminders-mobile-nav"');
  });

  it('keeps chat text-only with an internal message scroller and shared dock', () => {
    expect(chat).toContain('sendChatTextMessage');
    expect(chat).toContain('chat-composer');
    expect(chat).not.toContain('CloudflareTransferNotice');
    expect(chat).not.toContain('type="file"');
    expect(shellCss).toContain('.chat-message-area');
    expect(shellCss).toContain('overflow-y: auto !important');
  });

  it('keeps the five required navigation tabs in the same shell', () => {
    const start = shell.indexOf('aria-label="پیمایش اصلی برنامه"');
    const end = shell.indexOf('</nav>}', start);
    const dock = shell.slice(start, end);
    const labels = ['خانه', 'یادآورها', 'عملیات', 'چت', 'بیشتر'];
    const indexes = labels.map(label => dock.indexOf('<span>' + label + '</span>'));
    expect(indexes.every(index => index >= 0)).toBe(true);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect((dock.match(/<button type="button"/g) || []).length).toBe(5);
  });
});
