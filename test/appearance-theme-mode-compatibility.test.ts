import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const themeCss = read('src/styles/app-theme.css');
const context = read('src/context/AppearanceContext.tsx');
const settings = read('src/pages/SettingsEnterprisePage.tsx');
const shell = read('src/components/AppShell.tsx');
const html = read('index.html');
const lightManifest = JSON.parse(read('public/manifest.webmanifest')) as { theme_color: string; background_color: string };
const darkManifest = JSON.parse(read('public/manifest-dark.webmanifest')) as { theme_color: string; background_color: string };

function tokens(selector: string): Record<string, string> {
  const match = themeCss.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'));
  if (!match) throw new Error('Missing theme tokens: ' + selector);
  return Object.fromEntries([...match[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((item) => [item[1], item[2].trim()]));
}
function luminance(hex: string): number {
  const values = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(hex.replace('#', '').slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
}
const contrast = (a: string, b: string) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('day/night appearance contract', () => {
  const day = tokens(':root');
  const night = tokens(':root[data-theme="dark"]');

  it('defines only system-aware light and dark semantic palettes', () => {
    expect(themeCss).toContain(':root {');
    expect(themeCss).toContain(':root[data-theme="dark"] {');
    expect(themeCss).not.toContain('data-visual-style');
    expect(themeCss).not.toContain('data-layout-preset');
    expect(day.bg).toBe('#F5F7FA');
    expect(day.text).toBe('#101828');
    expect(night.bg).toBe('#1A232D');
    expect(night.text).toBe('#F7F9FC');
  });

  it('meets text and control contrast targets in both modes', () => {
    for (const mode of [day, night]) {
      expect(contrast(mode.text, mode.bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(mode.text, mode.surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(mode['text-muted'], mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode['text-muted'], mode.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.border, mode.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(mode.primary, mode.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#FFFFFF', mode['primary-fill'])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('defaults to the operating-system setting and persists a manual override', () => {
    expect(context).toContain("export type ThemePreference = 'system' | ThemeMode");
    expect(context).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(context).toContain("localStorage.getItem(THEME_PREFERENCE_KEY)");
    expect(context).toContain("localStorage.setItem(THEME_PREFERENCE_KEY, nextTheme)");
    expect(context).toContain('const toggleTheme =');
    expect(context).toContain('removeLegacyAppearanceSettings');
    expect(shell).toContain('native-header-theme-toggle');
    expect(shell).toContain('onClick={toggleTheme}');
  });

  it('removes old appearance selectors without replacing other settings modules', () => {
    const start = settings.indexOf("if(current==='appearance')return");
    const end = settings.indexOf(';if(current===', start + 5);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const appearancePage = settings.slice(start, end);
    expect(appearancePage).not.toContain('visual-theme-options');
    expect(appearancePage).not.toContain('layout-preset-options');
    expect(appearancePage).not.toContain('appearance-color-swatch');
    expect(appearancePage).toContain('appearance.setTheme');
    expect(settings).toContain('/settings/messengers');
    expect(settings).toContain('appearance.setSidebarCollapsed');
    expect(settings).toContain('legacyAppearanceKeys');
  });

  it('migrates the former theme and clears palette-only preferences', () => {
    for (const key of ['accentColor', 'comfort', 'density', 'layoutPreset', 'visualStyle']) {
      expect(context).toContain("'" + key + "'");
    }
    expect(context).toContain("localStorage.getItem('theme')");
    expect(context).toContain("localStorage.removeItem('theme')");
    expect(context).toContain('removeLegacyAppearanceSettings');
  });

  it('sets initial browser theme before React and synchronizes the PWA manifests', () => {
    expect(html).toContain("localStorage.getItem('customs-theme-preference')");
    expect(html).toContain("window.matchMedia('(prefers-color-scheme: dark)')");
    expect(html.indexOf('app-theme-color')).toBeLessThan(html.indexOf('/src/main.tsx'));
    expect(html).toContain("'/manifest-dark.webmanifest'");
    expect(context).toContain("themeColor.content = theme === 'dark' ? '#1A232D' : '#F5F7FA'");
    expect(context).toContain("manifestLink.href = theme === 'dark' ? '/manifest-dark.webmanifest' : '/manifest.webmanifest'");
    expect(lightManifest.theme_color).toBe('#F5F7FA');
    expect(lightManifest.background_color).toBe('#F5F7FA');
    expect(darkManifest.theme_color).toBe('#1A232D');
    expect(darkManifest.background_color).toBe('#1A232D');
  });

  it('keeps Persian text readable at the base font size', () => {
    expect(themeCss).toContain('font-size: 16px;');
    expect(themeCss).toContain('line-height: 1.7;');
    expect(themeCss).toContain('font-family: Vazirmatn');
  });
});
