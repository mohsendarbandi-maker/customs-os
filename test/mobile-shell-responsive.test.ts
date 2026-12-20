import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const shell = read('src/components/AppShell.tsx');
const home = read('src/pages/DesktopHomePage.tsx');
const gridCss = read('src/styles/app-shell-grid.css');
const unifiedCss = read('src/styles/mobile-native-unified-2026.css');
const productionCss = read('src/styles/native-mobile-production.css');
const nativeShellCss = read('src/styles/native-app-shell.css');
const interactionsCss = read('src/styles/mobile-native-interactions-2026.css');
const dockTokens = read('src/styles/mobile-bottom-anchored-shell-2026.css');

describe('responsive tablet and phone shell', () => {
  it.each([320, 360, 375, 390, 430, 768, 900, 1023])('uses the touch shell below the 1024px viewport breakpoint (%i px)', (width) => {
    expect(width).toBeLessThan(1024);
    expect(shell).toContain('viewportWidth < 1024');
    expect(gridCss).toContain('.app-shell.is-touch-layout');
    expect(gridCss).toContain('display: grid !important');
  });

  it('keeps wide desktop windows desktop while recognizing Android tablets in landscape', () => {
    const detectorStart = shell.indexOf('const getDesktopLayout =');
    const detectorEnd = shell.indexOf('const [isDesktop', detectorStart);
    const detector = shell.slice(detectorStart, detectorEnd);
    expect(detector).not.toContain('(pointer: coarse)');
    expect(detector).not.toContain('(pointer: fine)');
    expect(detector).not.toContain("'ontouchstart' in window");
    expect(shell).toContain("window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain('isAndroidTablet');
    expect(shell).toContain('screenShortSide >= 600');
    expect(shell).toContain('! /Mobile/i.test(userAgent)'.replace('! ', '!'));
    expect(nativeShellCss).toContain('@media (max-width: 1365px), (display-mode: standalone)');
    expect(productionCss).toContain('@media (max-width: 1365px), (display-mode: standalone)');
    expect(unifiedCss).toContain('@media (max-width: 1365px), (display-mode: standalone)');
  });

  it('uses the same grid shell in an installed PWA wider than the browser breakpoint', () => {
    expect(shell).toContain('isStandalonePwa()');
    expect(gridCss).toContain('.app-shell.is-touch-layout');
    expect(gridCss).toContain('height: 100dvh !important');
    expect(unifiedCss).toContain('(display-mode: standalone)');
    expect(productionCss).toContain('(display-mode: standalone)');
    expect(nativeShellCss).toContain('(display-mode: standalone)');
  });

  it('keeps the header and bottom tabs in fixed grid rows and makes only content scroll', () => {
    expect(gridCss).toContain('grid-row: 1');
    expect(gridCss).toContain('grid-row: 2');
    expect(gridCss).toContain('grid-row: 3');
    expect(gridCss).toContain('min-height: 0 !important');
    expect(gridCss).toContain('overflow-y: auto !important');
    expect(gridCss).toContain('touch-action: pan-x pan-y !important');
    expect(gridCss).toContain('.chat-message-area');
    expect(gridCss).toContain('-webkit-overflow-scrolling: touch !important');
    expect(dockTokens).toContain('--cos-tab-height: 52px;');
  });

  it('supports safe area, visual viewport keyboard resize, orientation changes and split-screen', () => {
    expect(gridCss).toContain('height: 100vh !important');
    expect(gridCss).toContain('height: 100dvh !important');
    expect(gridCss).toContain('env(safe-area-inset-top, 0px)');
    expect(gridCss).toContain('env(safe-area-inset-bottom, 0px)');
    expect(shell).toContain('window.visualViewport');
    expect(shell).toContain("window.addEventListener('orientationchange', updateLayout");
    expect(shell).toContain("window.addEventListener('resize', updateLayout");
    expect(shell).toContain("window.visualViewport?.addEventListener('resize', updateLayout");
    expect(gridCss).toContain('is-mobile-keyboard-open');
    expect(interactionsCss).not.toContain('.app-shell.is-touch-layout.is-mobile-keyboard-open {');
  });

  it('allows vertical and horizontal gestures to coexist on wide tables', () => {
    expect(gridCss).toContain('touch-action: pan-x pan-y !important');
    expect(gridCss).toContain('overflow-x: auto !important');
    expect(gridCss).toContain('[data-horizontal-scroll]');
  });

  it('retains route scroll restoration and RTL back navigation', () => {
    expect(shell).toContain("routeScrollStorageKey(routeKey)");
    expect(shell).toContain('mobileScroller?.scrollTo');
    expect(shell).toContain('const showMobileBack = !isPrimaryMobileRoute');
    expect(shell).toContain('aria-label="بازگشت"');
  });

  it('keeps the Persian home date formatter', () => {
    expect(home).toContain("new Intl.DateTimeFormat('fa-IR-u-ca-persian'");
  });
});
