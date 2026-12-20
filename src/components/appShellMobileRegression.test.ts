import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const shell = read('src/components/AppShell.tsx');
const mobileCss = read('src/styles/mobile-polish.css');
const premiumMobileCss = read('src/styles/mobile-app-premium.css');
const reminders = read('src/features/reminders/RemindersPage.tsx');
const appSource = read('src/App.tsx');
const mainSource = read('src/main.tsx');
const shellCss = read('src/styles/app-shell-grid.css');
const dockTokens = read('src/styles/mobile-bottom-anchored-shell-2026.css');

describe('safe stale-chunk recovery', () => {
  it('does not automatically reload a page when a lazy route chunk fails', () => {
    expect(appSource).not.toContain('__chunk_reload');
    expect(appSource).not.toContain('window.location.replace(url.toString())');
    expect(appSource).not.toContain('customs-os:chunk-retry:');
    expect(mainSource).toContain('registration.update()');
    expect(mainSource).toContain('onClick={() => window.location.reload()}');
  });

  it('checks for a fresh worker without unregistering or clearing caches', () => {
    expect(mainSource).toContain('registration.update()');
    expect(mainSource).not.toContain('registration.unregister()');
    expect(mainSource).not.toContain('caches.delete(');
  });
});

describe('single responsive AppShell', () => {
  it('selects browser layout by viewport and installed app mode, not pointer capability', () => {
    expect(shell).toContain("window.visualViewport?.width || window.innerWidth");
    expect(shell).toContain("window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain('viewportWidth < 1024');
    const detectorStart = shell.indexOf('const getDesktopLayout =');
    const detectorEnd = shell.indexOf('const [isDesktop', detectorStart);
    const detector = shell.slice(detectorStart, detectorEnd);
    expect(detector).not.toContain('(pointer: coarse)');
    expect(detector).not.toContain('(pointer: fine)');
    expect(detector).not.toContain("'ontouchstart' in window");
    expect(shell).not.toContain('Math.min(viewportWidth, screenWidth)');
    expect(shell).toContain('is-touch-layout');
    expect(shell).toContain('{isDesktop && (');
    expect(shell).toContain('{isDesktop && <header className="app-topbar">');
  });

  it('keeps viewport and display-mode changes synchronized after resize and rotation', () => {
    expect(shell).toContain("const widthMedia = window.matchMedia('(min-width: 1024px)')");
    expect(shell).toContain("const standaloneMedia = window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain("window.addEventListener('resize', updateLayout");
    expect(shell).toContain("window.addEventListener('orientationchange', updateLayout");
    expect(shell).toContain('window.visualViewport?.addEventListener');
  });

  it('mounts the dock inside AppShell as an in-flow grid row', () => {
    const start = shell.indexOf('{!isDesktop && <nav className="app-mobile-dock');
    const end = shell.indexOf('</nav>}', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const dock = shell.slice(start, end);
    expect(dock.match(/<button type="button"/g)).toHaveLength(5);
    for (const label of ['خانه', 'عملیات', 'یادآورها', 'چت', 'بیشتر']) {
      expect(dock).toContain(label);
    }
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('native-more-profile');
    expect(shell).toContain('native-more-search');
    expect(shell).toContain('native-more-grid');
    expect(shellCss).toContain('grid-row: 3');
    expect(dockTokens).not.toContain('position: fixed');
  });

  it('keeps chat and reminders inside the shared route scroll architecture', () => {
    expect(shell).toContain("const bare = location.pathname === '/login' || location.pathname === '/onboarding'");
    expect(reminders).not.toContain('<nav className="reminders-mobile-nav"');
    expect(shellCss).toContain('.chat-message-area');
    expect(shellCss).toContain('overflow-y: auto !important');
    expect(mobileCss).not.toContain('html:has(.reminders-app-standalone)');
  });

  it('keeps five navigation labels and a visible theme toggle in the header', () => {
    expect(shell).toContain('native-header-theme-toggle');
    expect(shell).toContain('aria-label={theme ===');
    expect(shell).toContain('onClick={toggleTheme}');
  });

  it('keeps shipment search in the page toolbar rather than as a fixed control', () => {
    const statuses = read('src/components/LatestShipmentStatuses.tsx');
    expect(statuses).toContain('className="shipment-board-search"');
    expect(premiumMobileCss).toContain('.shipment-board-search {');
    expect(premiumMobileCss).not.toContain('.shipment-board-search { position: fixed');
  });
});
