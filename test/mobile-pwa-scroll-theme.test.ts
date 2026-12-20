import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Android PWA shared shell and two-mode appearance contract', () => {
  const shell = read('../src/components/AppShell.tsx');
  const css = read('../src/styles/final-viewport-theme-contract.css');
  const appearance = read('../src/context/AppearanceContext.tsx');
  const worker = read('../src/sw.ts');
  const settings = read('../src/pages/SettingsEnterprisePage.tsx');
  const entry = read('../src/main.tsx');
  const compactCss = css.replace(/\s+/g, '');

  it('selects the touch shell from viewport/display mode rather than pointer capability', () => {
    expect(shell).toContain("matchMedia('(display-mode: standalone)')");
    expect(shell).toContain('return effectiveWidth >= 1024');
    expect(shell).not.toMatch(/pointer\s*:\s*coarse|hover\s*:\s*none/);
    expect(shell).toContain("window.addEventListener('resize', updateLayout");
  });

  it('defines a bounded three-row shell with one vertical touch scroller', () => {
    expect(css).toContain('grid-template-rows:');
    expect(compactCss).toContain('height:100dvh');
    expect(compactCss).toContain('min-height:0!important');
    expect(compactCss).toContain('overflow-y:auto!important');
    expect(compactCss).toContain('overscroll-behavior-y:contain!important');
    expect(compactCss).toContain('touch-action:pan-y!important');
    expect(compactCss).toContain('-webkit-overflow-scrolling:touch!important');
  });

  it('preserves horizontal pan in designated horizontal containers', () => {
    expect(compactCss).toContain('touch-action:pan-x pan-y!important');
    expect(compactCss).toContain('overflow-x:auto!important');
  });

  it('exposes only light and dark modes and removes old palette preferences', () => {
    expect(appearance).toContain("export type ThemeMode = 'light' | 'dark'");
    for (const legacy of ['accentColor', 'comfort', 'density', 'layoutPreset', 'visualStyle']) {
      expect(appearance).toContain(legacy);
    }
    expect(css).toContain(':root[data-theme="dark"]');
    expect(settings).not.toContain('visual-theme-options');
    expect(settings).not.toContain('layout-preset-options');
    expect(settings).not.toContain('setAccentColor');
  });

  it('loads the shared contract after legacy styles and rotates the navigation cache', () => {
    expect(entry.lastIndexOf("import './styles/final-viewport-theme-contract.css'"))
      .toBeGreaterThan(entry.lastIndexOf("import './styles/reminders-timeline.css'"));
    expect(worker).toContain('customs-os-navigation-v7');
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('native-header-theme-toggle');
  });
});
