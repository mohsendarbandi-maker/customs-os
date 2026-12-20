import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Android PWA shared shell and two-mode appearance contract', () => {
  const shell = read('../src/components/AppShell.tsx');
  const css = read('../src/styles/app-shell-grid.css');
  const theme = read('../src/styles/app-theme.css');
  const appearance = read('../src/context/AppearanceContext.tsx');
  const worker = read('../src/sw.ts');
  const entry = read('../src/main.tsx');
  const html = read('../index.html');
  const manifest = JSON.parse(read('../public/manifest.webmanifest')) as {
    theme_color: string;
    background_color: string;
  };
  const darkManifest = JSON.parse(read('../public/manifest-dark.webmanifest')) as {
    theme_color: string;
    background_color: string;
  };

  it('selects browser layout by viewport and installed display mode rather than pointer type', () => {
    expect(shell).toContain("window.visualViewport?.width || window.innerWidth");
    expect(shell).toContain("window.matchMedia('(display-mode: standalone)')");
    expect(shell).toContain('viewportWidth < 1024');
    expect(shell).not.toContain('pointer: coarse');
    expect(shell).not.toContain('hover: none');
    expect(shell).not.toContain("'ontouchstart' in window");
  });

  it('defines a bounded three-row shell with one vertical touch scroller', () => {
    expect(css).toContain('grid-template-rows:');
    expect(css).toContain('height: 100vh !important');
    expect(css).toContain('height: 100dvh !important');
    expect(css).toContain('min-height: 0 !important');
    expect(css).toContain('overflow-y: auto !important');
    expect(css).toContain('overscroll-behavior-y: contain !important');
    expect(css).toContain('touch-action: pan-x pan-y !important');
    expect(css).toContain('-webkit-overflow-scrolling: touch !important');
    expect(css).toContain('grid-row: 1');
    expect(css).toContain('grid-row: 2');
    expect(css).toContain('grid-row: 3');
  });

  it('preserves horizontal pan in designated horizontal containers', () => {
    expect(css).toContain('touch-action: pan-x pan-y !important');
    expect(css).toContain('overflow-x: auto !important');
    expect(css).toContain('[data-horizontal-scroll]');
  });

  it('exposes only light and dark modes and removes old palette preferences', () => {
    expect(appearance).toContain("export type ThemeMode = 'light' | 'dark'");
    expect(appearance).toContain("export type ThemePreference = 'system' | ThemeMode");
    expect(appearance).toContain('removeLegacyAppearanceSettings');
    expect(theme).toContain(':root[data-theme="dark"]');
    expect(theme).not.toContain('data-visual-style');
    expect(theme).not.toContain('data-layout-preset');
    expect(theme).toContain('--text: #101828;');
    expect(theme).toContain('--text: #F7F9FC;');
  });

  it('applies the theme before React, syncs browser chrome and keeps manifest launch colors stable', () => {
    expect(html).toContain("localStorage.getItem('customs-theme-preference')");
    expect(html).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(html.indexOf('app-theme-color')).toBeLessThan(html.indexOf('/src/main.tsx'));
    expect(appearance).toContain(`document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')`);
    expect(html).toContain("document.createElement('link')");
    expect(html).toContain("'/manifest-dark.webmanifest'");
    expect(appearance).toContain("manifestLink.href = theme === 'dark' ? '/manifest-dark.webmanifest' : '/manifest.webmanifest'");
    expect(manifest.theme_color).toBe('#F5F7FA');
    expect(manifest.background_color).toBe('#F5F7FA');
    expect(darkManifest.theme_color).toBe('#1A232D');
    expect(darkManifest.background_color).toBe('#1A232D');
  });

  it('loads the shared contract after legacy styles and rotates the navigation cache', () => {
    expect(entry.lastIndexOf("import './styles/app-theme.css'"))
      .toBeGreaterThan(entry.lastIndexOf("import './styles/reminders-timeline.css'"));
    expect(entry.lastIndexOf("import './styles/app-shell-grid.css'"))
      .toBeGreaterThan(entry.lastIndexOf("import './styles/app-theme.css'"));
    expect(worker).toContain("cacheName:'customs-os-navigation-v8'");
    expect(worker).not.toContain("cacheName:'customs-os-navigation-v7'");
  });
});
