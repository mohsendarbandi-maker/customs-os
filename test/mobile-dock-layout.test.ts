import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath: string) => fs.readFileSync(path.resolve(testDir, relativePath), 'utf8');

describe('shared app shell and bottom navigation geometry', () => {
  const entry = read('../src/main.tsx');
  const layout = read('../src/styles/app-shell-grid.css');
  const tokens = read('../src/styles/mobile-bottom-anchored-shell-2026.css');
  const shell = read('../src/components/AppShell.tsx');

  it('loads the shared shell geometry after legacy mobile and theme styles', () => {
    expect(entry).toContain("import './styles/app-theme.css';");
    expect(entry).toContain("import './styles/app-shell-grid.css';");
    expect(entry.indexOf("import './styles/app-shell-grid.css';"))
      .toBeGreaterThan(entry.indexOf("import './styles/app-theme.css';"));
  });

  it('keeps the dock inside the shell and removes fixed positioning and document height extension', () => {
    expect(shell).not.toContain('createPortal');
    expect(shell).toContain('{!isDesktop && <nav className="app-mobile-dock');
    expect(layout).toContain('.app-shell.is-touch-layout > .app-mobile-dock.native-bottom-tabs');
    expect(layout).toContain('position: relative !important');
    expect(layout).toContain('grid-row: 3');
    expect(tokens).not.toContain('position: fixed');
    expect(tokens).not.toContain('height: calc(100dvh + var(--cos-tab-safe-area))');
  });

  it('pins the header, content and dock into three non-overlapping rows', () => {
    expect(layout).toContain('grid-template-rows:');
    expect(layout).toContain('grid-row: 1');
    expect(layout).toContain('grid-row: 2');
    expect(layout).toContain('grid-row: 3');
    expect(layout).toContain('minmax(0, 1fr)');
    expect(layout).toContain('overflow-y: auto !important');
    expect(layout).toContain('min-height: 0 !important');
  });

  it('keeps the real device safe area in header and bottom navigation', () => {
    expect(tokens).toContain('--cos-tab-height: 52px;');
    expect(tokens).toContain('--cos-tab-safe-area: env(safe-area-inset-bottom, 0px);');
    expect(layout).toContain('env(safe-area-inset-top, 0px)');
    expect(layout).toContain('env(safe-area-inset-bottom, 0px)');
    expect(layout).toContain('padding: 0 6px var(--cos-tab-safe-area) !important');
  });

  it('keeps the five required primary navigation tabs in RTL order', () => {
    const start = shell.indexOf('aria-label="پیمایش اصلی برنامه"');
    const end = shell.indexOf('</nav>}', start);
    const dock = shell.slice(start, end);
    const labels = ['خانه', 'یادآورها', 'عملیات', 'چت', 'بیشتر'];
    const indexes = labels.map(label => dock.indexOf('<span>' + label + '</span>'));
    expect(indexes.every(index => index >= 0)).toBe(true);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
    expect((dock.match(/<button type="button"/g) || []).length).toBe(5);
  });
});
