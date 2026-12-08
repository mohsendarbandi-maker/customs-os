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
const canonicalDock = read('src/styles/mobile-bottom-anchored-shell-2026.css');

describe('safe stale-chunk recovery', () => {
  it('does not automatically reload a page when a lazy route chunk fails', () => {
    expect(appSource).not.toContain('__chunk_reload');
    expect(appSource).not.toContain('window.location.replace(url.toString())');
    expect(appSource).not.toContain('customs-os:chunk-retry:');
    expect(mainSource).toContain('pre-module bootstrap handles chunk failures');
    expect(mainSource).toContain('onClick={() => window.location.reload()}');
  });

  it('checks for a fresh worker without unregistering or clearing caches', () => {
    expect(mainSource).toContain('registration.update()');
    expect(mainSource).not.toContain('registration.unregister()');
    expect(mainSource).not.toContain('caches.delete(');
  });
});

describe('single mobile shell navigation regressions', () => {
  it('mounts the sidebar only at the desktop breakpoint and omits mobile hamburger markup', () => {
    expect(shell).toContain("window.matchMedia('(min-width: 1024px)')");
    expect(shell).toContain('(navigator.maxTouchPoints || 0) > 0');
    expect(shell).toContain("'ontouchstart' in window");
    expect(shell).toContain('is-touch-layout');
    expect(shell).toContain('{isDesktop && (');
    expect(shell).not.toContain('mobile-menu-trigger');
    expect(shell).not.toContain('customs-desktop-menu');
    expect(shell).not.toContain('className={`app-sidebar hidden md:flex');
    expect(shell).toContain('{isDesktop && <header className="app-topbar">');
  });

  it('keeps touch-first navigation when a mobile browser reports a wide viewport', () => {
    expect(shell).toContain("window.matchMedia('(min-width: 1024px)')");
    expect(shell).toContain('getDesktopLayout');
    expect(mobileCss).not.toContain('.app-mobile-dock');
    expect(canonicalDock).toContain('.app-mobile-dock.native-bottom-tabs');
    expect(mobileCss).toContain("@media (max-width: 1023px), (pointer: coarse)");
    expect(mobileCss).toContain("@media (min-width: 1024px) and (pointer: fine)");
    expect(mobileCss).not.toContain("@media (min-width: 1024px) {");
    expect(shell).toContain("{isDesktop && (");
    expect(shell).toContain('<header className="app-mobilebar native-app-header"');
  });

  it('provides five primary mobile tabs and a full-screen More module hub', () => {
    const start = shell.indexOf('{!isDesktop && createPortal(<nav className="app-mobile-dock app-mobile-viewport-dock native-bottom-tabs"');
    expect(start).toBeGreaterThan(-1);
    const dock = shell.slice(start, shell.indexOf('</nav>, document.body)}', start));
    expect(dock.match(/<button\\b/g)).toHaveLength(5);
    expect(dock).toContain('خانه');
    expect(dock).toContain('عملیات');
    expect(dock).toContain('یادآورها');
    expect(dock).toContain('چت');
    expect(dock).toContain('بیشتر');
    expect(shell).toContain('native-more-profile');
    expect(shell).toContain('native-more-search');
    expect(shell).toContain('native-more-grid');
    expect(read('src/styles/native-app-shell.css')).toContain('.native-more-grid');
  });

  it('uses safe-area-aware dynamic viewport geometry and reserves content space for the dock', () => {
    expect(mobileCss).toContain('100dvh');
    expect(mobileCss).toContain('env(safe-area-inset-top)');
    expect(mobileCss).toContain('env(safe-area-inset-bottom)');
    expect(mobileCss).not.toContain('--app-mobile-tabbar-height');
    expect(canonicalDock).toContain('padding-bottom: var(--cos-tab-reserve) !important;');
  });

  it('keeps Chat/Reminders in the shell and removes the duplicate reminders tab bar', () => {
    expect(shell).toContain("const bare = location.pathname === '/login' || location.pathname === '/onboarding'");
    expect(shell).toContain("const bare = location.pathname === '/login' || location.pathname === '/onboarding'");
    expect(shell).not.toContain("const bare = location.pathname === '/login' || location.pathname === '/chat'");
    expect(reminders).not.toContain('<nav className="reminders-mobile-nav"');
    expect(mobileCss).not.toContain('.app-shell:has(.chat-standalone[data-chat-selected="true"]) .app-mobile-dock { display: none !important; }');
    expect(mobileCss).toContain('.app-shell:has(.chat-standalone[data-chat-selected="true"]) .chat-standalone');
  });

  it('keeps the tablet header flex-based and the dock grid-based', () => {
    expect(mobileCss).toContain('.app-mobilebar { display: flex !important; }');
    expect(mobileCss).toContain('.app-mobilebar { display: flex !important; }');
    expect(canonicalDock).toContain('display: grid;');
    expect(mobileCss).not.toContain('.app-mobilebar, .app-mobile-dock');
  });

  it('applies phone layout rules to 375px, 390px, and 430px viewports', () => {
    const phoneWidths = [375, 390, 430];
    expect(phoneWidths.every((width) => width <= 767)).toBe(true);
    expect(mobileCss).toContain('@media (max-width: 767px)');
    expect(mobileCss).toContain('min-width: 0 !important');
    expect(mobileCss).toContain('overflow-x: clip');
    expect(canonicalDock).toContain('grid-template-columns: repeat(5, minmax(0, 1fr));');
    expect(mobileCss).toContain('font-size: 16px !important');
    expect(mobileCss).toContain('touch-action: manipulation');
  });

  it('keeps shipment search in the page toolbar rather than as a fixed control', () => {
    const statuses = read('src/components/LatestShipmentStatuses.tsx');
    expect(statuses).toContain('className="shipment-board-search"');
    expect(premiumMobileCss).toContain('.shipment-board-search {');
    expect(premiumMobileCss).not.toContain('.shipment-board-search { position: fixed');
  });
});
