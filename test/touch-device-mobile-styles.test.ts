import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const grid = fs.readFileSync(path.join(root, 'src/styles/app-shell-grid.css'), 'utf8');
const native = fs.readFileSync(path.join(root, 'src/styles/native-app-shell.css'), 'utf8');
const shell = fs.readFileSync(path.join(root, 'src/components/AppShell.tsx'), 'utf8');
const dock = fs.readFileSync(path.join(root, 'src/styles/mobile-bottom-anchored-shell-2026.css'), 'utf8');

describe('tablet/mobile scroll contract', () => {
  it('does not use coarse pointer as the application-layout detector', () => {
    expect(shell).not.toContain("window.matchMedia('(pointer: coarse)')");
    expect(shell).not.toContain("window.matchMedia('(hover: none)')");
    expect(shell).toContain("window.matchMedia('(display-mode: standalone)')");
  });

  it('uses a single grid-based vertical scroller with native touch momentum', () => {
    expect(grid).toContain('display: grid !important');
    expect(grid).toContain('overflow-y: auto !important');
    expect(grid).toContain('touch-action: pan-x pan-y !important');
    expect(grid).toContain('-webkit-overflow-scrolling: touch !important');
    expect(grid).toContain('overscroll-behavior-y: contain !important');
    expect(native).not.toContain('overflow: hidden !important;\n    overscroll-behavior: none');
  });

  it('keeps horizontal scrollers pan-x/pan-y and the dock in the third grid row', () => {
    expect(grid).toContain('touch-action: pan-x pan-y !important');
    expect(grid).toContain('grid-row: 3');
    expect(dock).not.toContain('position: fixed');
    expect(dock).not.toContain('100dvh + var(--cos-tab-safe-area)');
  });

  it('does not register a touchmove handler that blocks native scrolling', () => {
    expect(shell).not.toMatch(/addEventListener\(['"]touchmove['"]/i);
    expect(shell).not.toMatch(/touchmove[\s\S]{0,240}preventDefault\s*\(/i);
  });
});
