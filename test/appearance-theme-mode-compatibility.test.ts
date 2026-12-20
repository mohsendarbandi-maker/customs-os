import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const themeCss = read('src/styles/app-theme.css');
const context = read('src/context/AppearanceContext.tsx');
const settings = read('src/pages/SettingsEnterprisePage.tsx');
const appShell = read('src/components/AppShell.tsx');
const html = read('index.html');
const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
  theme_color: string;
  background_color: string;
};
const darkManifest = JSON.parse(read('public/manifest-dark.webmanifest')) as {
  theme_color: string;
  background_color: string;
};

function tokenBlock(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = themeCss.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  if (!match) throw new Error('Missing theme token block: ' + selector);
  const vars: Record<string, string> = {};
  for (const token of match[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    vars[token[1]] = token[2].trim();
  }
  return vars;
}

function luminance(hex: string): number {
  const normalized = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const value = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('two-mode day/night appearance', () => {
  const day = tokenBlock(':root');
  const night = tokenBlock(':root[data-theme="dark"]');

  it('defines exactly one light and one dark semantic token set', () => {
    expect(themeCss).toContain(':root {');
    expect(themeCss).toContain(':root[data-theme="dark"] {');
    expect(themeCss).not.toContain('data-visual-style');
    expect(themeCss).not.toContain('data-comfort');
    expect(themeCss).not.toContain('data-layout-preset');
    expect(day.bg).toBe('#F5F7FA');
    expect(night.bg).toBe('#1A232D');
    expect(night.bg).not.toBe('#000000');
    expect(day.surface).toBe('#FFFFFF');
    expect(night.surface).not.toBe('#000000');
  });

  it('passes WCAG AAA for main and secondary text and AA for primary controls in both modes', () => {
    for (const mode of [day, night]) {
      expect(contrast(mode.text, mode.bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(mode.text, mode.surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(mode.border, mode.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.border, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode['text-muted'], mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode['text-muted'], mode.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.primary, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#FFFFFF', mode['primary-fill'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.success, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.warning, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.danger, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#FFFFFF', mode['danger-fill'])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('defaults to the operating-system scheme and persists a manual day/night override', () => {
    expect(context).toContain("export type ThemePreference = 'system' | ThemeMode");
    expect(context).toContain("localStorage.getItem(THEME_PREFERENCE_KEY)");
    expect(context).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(context).toContain('const toggleTheme =');
    expect(context).toContain("localStorage.setItem(THEME_PREFERENCE_KEY, nextTheme)");
    expect(context).toContain("root.dataset.theme = theme");
    expect(appShell).toContain('native-header-theme-toggle');
    expect(appShell).toContain('onClick={toggleTheme}');
  });

  it('removes appearance controls from settings while preserving messenger settings', () => {
    expect(settings).not.toContain('visual-theme-options');
    expect(settings).not.toContain('layout-preset-options');
    expect(settings).not.toContain('accentColor');
    expect(settings).not.toContain('density');
    expect(settings).not.toContain('setVisualStyle');
    expect(settings).toContain('/settings/messengers');
  });

  it('migrates old appearance storage and removes obsolete palette preferences', () => {
    for (const key of ['accentColor', 'comfort', 'density', 'layoutPreset', 'visualStyle']) {
      expect(context).toContain(`'${key}'`);
    }
    expect(context).toContain('removeLegacyAppearanceSettings');
    expect(context).toContain("localStorage.setItem(THEME_PREFERENCE_KEY, legacy)");
    expect(context).toContain("localStorage.getItem('theme')");
    expect(context).toContain("localStorage.removeItem('theme')");
    expect(context).toContain("localStorage.removeItem(key)");
  });

  it('sets the first paint theme before React and keeps runtime browser chrome synchronized', () => {
    expect(html).toContain("localStorage.getItem('customs-theme-preference')");
    expect(html).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(html.indexOf('app-theme-color')).toBeLessThan(html.indexOf('/src/main.tsx'));
    expect(context).toContain(`document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')`);
    expect(html).toContain("document.createElement('link')");
    expect(html).toContain("'/manifest-dark.webmanifest'");
    expect(context).toContain("manifestLink.href = theme === 'dark' ? '/manifest-dark.webmanifest' : '/manifest.webmanifest'");
    expect(manifest.theme_color).toBe('#F5F7FA');
    expect(manifest.background_color).toBe('#F5F7FA');
    expect(darkManifest.theme_color).toBe('#1A232D');
    expect(darkManifest.background_color).toBe('#1A232D');
  });

  it('keeps Persian text at a readable base size and line height', () => {
    expect(themeCss).toContain('font-size: 16px;');
    expect(themeCss).toContain('line-height: 1.7;');
    expect(themeCss).toContain('font-family: Vazirmatn');
  });
});
