import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('native unified viewport shell', () => {
  const shell = read('src/components/AppShell.tsx');
  const main = read('src/main.tsx');
  const nativeStyles = read('src/styles/native-app-shell.css');
  const grid = read('src/styles/app-shell-grid.css');

  it('keeps one contextual mobile header and reserves safe area within the header row', () => {
    expect(shell).toContain('native-app-header');
    expect(shell).toContain('{currentPageLabel}');
    expect(grid).toContain('grid-row: 1');
    expect(grid).toContain('env(safe-area-inset-top, 0px)');
    expect(shell).not.toContain('native-system-status');
  });

  it('renders exactly five primary tabs in the required RTL order', () => {
    const start = shell.indexOf('aria-label="پیمایش اصلی برنامه"');
    const end = shell.indexOf('</nav>}', start);
    const dock = shell.slice(start, end);
    const labels = ['خانه', 'یادآورها', 'عملیات', 'چت', 'بیشتر'];
    const indexes = labels.map(label => dock.indexOf('<span>' + label + '</span>'));
    expect(indexes.every(index => index >= 0)).toBe(true);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect((dock.match(/<button type="button"/g) || []).length).toBe(5);
  });

  it('uses a shell-owned More module hub with profile and searchable module grid', () => {
    expect(shell).toContain("go('/more')");
    expect(shell).toContain('const isMoreTab');
    expect(shell).toContain('native-more-profile');
    expect(shell).toContain('native-more-search');
    expect(shell).toContain('native-more-grid');
    expect(nativeStyles).toContain('.native-more-page');
  });

  it('keeps every module in a single content scroller and keyed route stage', () => {
    expect(shell).toContain('future-route-stage');
    expect(shell).toContain('key={location.pathname + location.search}');
    expect(grid).toContain('.app-content');
    expect(grid).toContain('.future-route-stage');
    expect(grid).toContain('overflow-y: auto !important');
    expect(grid).toContain('touch-action: pan-x pan-y !important');
  });

  it('does not use a portal for global tabs or hide the dock in chat', () => {
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('native-bottom-tabs');
    expect(grid).toContain('.app-shell.is-touch-layout.is-chat-route');
    expect(grid).toContain('grid-row: 3');
    expect(grid).toContain('.chat-message-area');
  });

  it('keeps the global quick-create behavior and text-chat capability', () => {
    expect(shell).toContain("go('/operations?tab=pre-declaration')");
    expect(shell).toContain("goMobileTab('/reminders')");
    expect(shell).toContain("goMobileTab('/chat')");
    expect(read('src/features/reminders/RemindersPage.tsx')).toContain('cloudflareRemindersApi.create');
    const chat = read('src/features/chat/ChatPage.tsx');
    expect(chat).toContain('chat-composer');
    expect(chat).toContain('sendChatTextMessage');
    expect(chat).not.toContain('CloudflareTransferNotice');
    expect(chat).not.toContain('type="file"');
  });

  it('keeps viewport resizing and mobile route scroll restoration', () => {
    expect(shell).toContain('window.visualViewport');
    expect(shell).toContain("window.addEventListener('orientationchange'");
    expect(shell).toContain("document.querySelector<HTMLElement>('.app-shell .app-content')");
    expect(shell).toContain('mobileScroller?.scrollTo');
  });

  it('loads the native shell layer before the final grid geometry contract', () => {
    expect(main.indexOf("import './styles/app-shell-grid.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/native-app-shell.css';"));
  });
});
