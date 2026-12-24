import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const nativeCss = read('src/styles/mobile-native-workspace.css');
const gridCss = read('src/styles/app-shell-grid.css');
const main = read('src/main.tsx');
const shell = read('src/components/AppShell.tsx');
const dashboard = read('src/pages/DesktopHomePage.tsx');
const shipment = read('src/pages/ShipmentFirstPage.tsx');
const pdf = read('src/pages/PdfStudioPage.tsx');
const fileManager = read('src/pages/FileManagerPage.tsx');
const settings = read('src/pages/SettingsEnterprisePage.tsx');

describe('native mobile and tablet workspace screens', () => {
  it('loads the phone screen system before the final shared shell contract', () => {
    expect(main).toContain("import './styles/mobile-native-workspace.css';");
    expect(main.indexOf("import './styles/mobile-native-workspace.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/ocean-pro-ui.css';"));
    expect(main.indexOf("import './styles/app-shell-grid.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/mobile-native-workspace.css';"));
  });

  it('uses a safe-area-aware grid header and an in-flow bottom navigation row', () => {
    expect(gridCss).toContain('.app-shell.is-touch-layout > .app-mobilebar.native-app-header');
    expect(gridCss).toContain('grid-row: 1');
    expect(gridCss).toContain('position: relative !important');
    expect(nativeCss).not.toContain('.app-shell.is-touch-layout {');
    expect(shell).toContain('aria-label="پیمایش اصلی برنامه"');
    expect(shell).toContain('native-bottom-tabs');
    expect(shell).not.toContain('createPortal');
    expect(gridCss).toContain('grid-row: 3');
    expect(gridCss).toContain('position: relative !important');
    expect(gridCss).toContain('env(safe-area-inset-bottom, 0px)');
  });

  it('adds visible dashboard shortcuts as real navigation links', () => {
    expect(dashboard).toContain('className="mobile-dashboard-actions"');
    expect(dashboard).toContain('to="/operations?tab=pre-declaration"');
    expect(dashboard).toContain('to="/registration-orders"');
    expect(dashboard).toContain('to="/pdf-studio"');
    expect(dashboard).toContain('to="/file-manager"');
    expect(nativeCss).toContain('.mobile-dashboard-actions > a');
  });

  it('preserves the dedicated new-shipment responsive layout', () => {
    expect(shipment).toContain('className="shipment-first-page');
    expect(nativeCss).toContain('.shipment-first-page');
    expect(nativeCss).toContain('min-width: 0 !important');
  });

  it('keeps dedicated mobile workspaces for PDF Studio, file manager and settings', () => {
    expect(pdf).toContain('className="pdf-studio-page min-h-[100dvh] w-full');
    expect(pdf).toContain('pdf-studio-app-body');
    expect(pdf).toContain('pdf-studio-tool-grid');
    expect(shell).toContain("const isPdfStudioRoute = location.pathname === '/pdf-studio';");
    expect(shell).toContain('pdf-studio-route-shell');
    expect(shell).toContain('if (isPdfStudioRoute) return');
    expect(fileManager).toContain('className="mobile-app-page file-manager-page');
    expect(settings).toContain('settings-enterprise-page');
    expect(nativeCss).toContain('.pdf-studio-page nav[aria-label="بخش‌های PDF Studio"]');
    expect(nativeCss).toContain('.file-manager-page');
    expect(nativeCss).toContain('.settings-enterprise-page');
  });

  it('keeps chat message scrolling independent from the global content scroller', () => {
    expect(gridCss).toContain('.app-shell.is-touch-layout.is-chat-route');
    expect(gridCss).toContain('.chat-message-area');
    expect(gridCss).toContain('overflow-y: auto !important');
    expect(gridCss).toContain('touch-action: pan-x pan-y !important');
    expect(shell).toContain('window.visualViewport');
  });
});
