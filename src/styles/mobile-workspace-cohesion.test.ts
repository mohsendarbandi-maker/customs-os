import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const mobileStyles = read('src/styles/mobile-workspace-cohesion.css');
const mobilePolish = read('src/styles/mobile-polish.css');
const canonicalDock = read('src/styles/mobile-bottom-anchored-shell-2026.css');
const shellCss = read('src/styles/app-shell-grid.css');
const themeCss = read('src/styles/app-theme.css');
const fileManager = read('src/pages/FileManagerPage.tsx');
const shipments = read('src/components/LatestShipmentStatuses.tsx');
const home = read('src/pages/DesktopHomePage.tsx');
const mainStyles = read('src/main.tsx');
const appShell = read('src/components/AppShell.tsx');
const appearanceContext = read('src/context/AppearanceContext.tsx');
const appearanceSettings = read('src/pages/SettingsEnterprisePage.tsx');

describe('mobile workspace and shared theme regressions', () => {
  it('keeps the existing dashboard visual hierarchy while using only semantic day/night tokens', () => {
    expect(mainStyles).toContain("import './styles/ocean-pro-ui.css';");
    expect(mainStyles.indexOf("import './styles/app-theme.css';")).toBeGreaterThan(mainStyles.indexOf("import './styles/ocean-pro-ui.css';"));
    expect(mainStyles.indexOf("import './styles/app-shell-grid.css';")).toBeGreaterThan(mainStyles.indexOf("import './styles/app-theme.css';"));
    const oceanCss = read('src/styles/ocean-pro-ui.css');
    expect(oceanCss).toContain('.customs-home header');
    expect(oceanCss).toContain('.customs-stat-line');
    expect(oceanCss).toContain('.customs-widget-frame');
    expect(oceanCss).toContain('.shipment-compact-row');
    expect(oceanCss).not.toContain('data-visual-style');
    expect(oceanCss).not.toContain('data-layout-preset');
    expect(themeCss).toContain(':root[data-theme="dark"]');
    expect(themeCss).toContain('--surface: #FFFFFF;');
    expect(themeCss).toContain('--surface: #222D39;');
  });

  it('keeps navigation in the shell grid instead of a body-level fixed portal', () => {
    expect(appShell).not.toContain('createPortal');
    expect(appShell).toContain('{!isDesktop && <nav className="app-mobile-dock');
    expect(shellCss).toContain('.app-mobile-dock.native-bottom-tabs');
    expect(shellCss).toContain('grid-row: 3');
    expect(shellCss).toContain('position: relative !important');
    expect(canonicalDock).not.toContain('position: fixed');
    expect(mobilePolish).not.toContain('.app-mobile-dock');
  });

  it('removes all user-selectable palettes, layout presets and density settings', () => {
    for (const source of [appearanceContext, appearanceSettings, mobileStyles, themeCss, read('src/styles/mobile-reference-final.css'), read('src/styles/mobile-reference-redesign.css')]) {
      expect(source).not.toContain('visual-theme-options');
      expect(source).not.toContain('layout-preset-options');
      expect(source).not.toContain('data-visual-style');
      expect(source).not.toContain('data-layout-preset');
    }
    expect(appearanceContext).toContain("export type ThemeMode = 'light' | 'dark'");
    expect(appearanceContext).toContain("export type ThemePreference = 'system' | ThemeMode");
    expect(appearanceSettings).toContain("id:'messengers'");
  });

  it('keeps file manager help collapsed and the search connected to the shipment archive', () => {
    expect(fileManager).toContain('className="file-manager-page');
    expect(fileManager).toContain('<details hidden={isCloudflareD1AuthHost()} className="file-manager-archive-help');
    expect(fileManager).toContain('placeholder="جست‌وجوی صاحب کالا، محموله یا سند…"');
    expect(fileManager).not.toContain('پوشه‌بندی خودکار بر اساس صاحب کالا، محموله و گمرک؛ آرشیو فایل اصلی در تلگرام.');
    expect(fileManager).not.toContain('فایل‌های جدید به همین گفتگو می‌روند؛ در تلگرام نام فایل یا برچسب را در همان گفتگو جست‌وجو کنید.');
    expect(mobileStyles).toContain('.file-manager-page-actions');
    expect(mobileStyles).toContain('.file-manager-archive-help');
  });

  it('renders the shipment progress as a labeled five-step card on phones', () => {
    expect(shipments).toContain("shortLabel: 'اسناد'");
    expect(shipments).toContain("label: 'اسناد حمل و قبض انبار'");
    expect(shipments).toContain('shipment-premium-step-dot');
    expect(shipments).toContain('shipment-premium-step-label');
    expect(read('src/styles/mobile-app-premium.css')).toContain('grid-template-columns: repeat(5,minmax(0,1fr))');
    expect(read('src/styles/mobile-app-premium.css')).toContain('.shipment-premium-steps');
    expect(read('src/styles/mobile-app-premium.css')).toContain('min-width: 0!important');
  });

  it('keeps the dashboard shipment board and removes its duplicated explanation', () => {
    expect(home).toContain('<LatestShipmentStatuses/>');
    expect(home).not.toContain('مراحل عملیات در یک نگاه؛ از ثبت محموله تا خروج گمرکی');
    expect(home).not.toContain('LIVE OPERATIONS');
  });

  it('keeps explicit horizontal data views scrollable inside the shared viewport', () => {
    expect(shellCss).toContain('.overflow-x-auto');
    expect(shellCss).toContain('overflow-x: auto !important');
    expect(shellCss).toContain('touch-action: pan-x pan-y !important');
    expect(mobileStyles).toContain('.app-content .future-route-stage .overflow-x-auto');
  });

  it('keeps the AI launcher above the dock without making the page itself non-scrollable', () => {
    expect(shellCss).toContain('.app-shell.is-touch-layout .ai-launcher');
    expect(shellCss).toContain('bottom: calc(var(--cos-tab-reserve) + 14px)');
    expect(shellCss).toContain('overflow-y: auto !important');
  });
});
