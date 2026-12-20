import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const shell = read('src/components/AppShell.tsx');
const grid = read('src/styles/app-shell-grid.css');
const theme = read('src/styles/app-theme.css');
const context = read('src/context/AppearanceContext.tsx');
const settings = read('src/pages/SettingsEnterprisePage.tsx');
const worker = read('src/sw.ts');
const entry = read('src/main.tsx');
const html = read('index.html');

describe('Android tablet and PWA scroll regression contract', () => {
  it('recognizes tablet landscape and standalone mobile layout without pointer heuristics', () => {
    expect(shell).toContain('isAndroidTablet');
    expect(shell).toContain('screenShortSide >= 600');
    expect(shell).toContain("window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain('viewportWidth < 1024');
    const detectorStart = shell.indexOf('const getDesktopLayout =');
    const detectorEnd = shell.indexOf('const [isDesktop', detectorStart);
    const detector = shell.slice(detectorStart, detectorEnd);
    expect(detector).not.toContain('(pointer: coarse)');
    expect(detector).not.toContain('(pointer: fine)');
    expect(detector).not.toContain("'ontouchstart' in window");
    expect(shell).toContain("const widthMedia = window.matchMedia('(min-width: 1024px)')");
    expect(shell).toContain("const standaloneMedia = window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain("window.addEventListener('orientationchange', updateLayout");
  });

  it('uses a bounded three-row shell and a single vertical content scroller', () => {
    expect(grid).toContain('grid-template-rows:');
    expect(grid).toContain('height: 100vh !important');
    expect(grid).toContain('height: 100dvh !important');
    expect(grid).toContain('min-height: 0 !important');
    expect(grid).toContain('overflow-y: auto !important');
    expect(grid).toContain('overscroll-behavior-y: contain !important');
    expect(grid).toContain('touch-action: pan-x pan-y !important');
    expect(grid).toContain('-webkit-overflow-scrolling: touch !important');
    expect(grid).toContain('grid-row: 1');
    expect(grid).toContain('grid-row: 2');
    expect(grid).toContain('grid-row: 3');
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('{!isDesktop && <nav className="app-mobile-dock');
  });

  it('keeps horizontally scrollable tables compatible with vertical touch movement', () => {
    expect(grid).toContain('overflow-x: auto !important');
    expect(grid).toContain('[data-horizontal-scroll]');
    expect(grid).toContain('touch-action: pan-x pan-y !important');
  });

  it('keeps chat message history independently scrollable inside the shared dock shell', () => {
    expect(grid).toContain('.app-shell.is-touch-layout.is-chat-route');
    expect(grid).toContain('.app-shell.is-touch-layout.is-chat-route > .app-main.is-chat-main');
    expect(grid).toContain('height: 100% !important');
    expect(grid).toContain('max-height: 100% !important');
    expect(grid).toContain('.chat-message-area');
    expect(grid).toContain('overflow-y: auto !important');
  });

  it('uses only light and dark semantic themes with automatic OS default', () => {
    expect(context).toContain("export type ThemeMode = 'light' | 'dark'");
    expect(context).toContain("export type ThemePreference = 'system' | ThemeMode");
    expect(context).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(theme).toContain(':root[data-theme="dark"]');
    expect(theme).not.toContain('data-visual-style');
    expect(settings).not.toContain('visual-theme-options');
    expect(settings).not.toContain('layout-preset-options');
  });

  it('applies theme tokens after the legacy styles and retains safe PWA worker lifecycle', () => {
    expect(entry.lastIndexOf("import './styles/app-theme.css'"))
      .toBeGreaterThan(entry.lastIndexOf("import './styles/jalali-calendar-hardening.css'"));
    expect(entry.lastIndexOf("import './styles/app-shell-grid.css'"))
      .toBeGreaterThan(entry.lastIndexOf("import './styles/app-theme.css'"));
    expect(worker).toContain('self.skipWaiting()');
    expect(worker).toContain('clientsClaim()');
    expect(worker).toContain('cleanupOutdatedCaches()');
    expect(worker).toContain('precacheAndRoute(self.__WB_MANIFEST)');
    expect(worker).toContain('oldNavigationCaches.map((name) => caches.delete(name))');
    expect(worker).toContain('/^customs-os-navigation-v\\d+$/');
    expect(worker).not.toContain("caches.keys()).filter(() => true");
    expect(html).toContain("localStorage.getItem('customs-theme-preference')");
    expect(html.indexOf('app-theme-color')).toBeLessThan(html.indexOf('/src/main.tsx'));
  });
});
