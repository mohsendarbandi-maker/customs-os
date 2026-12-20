import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Customs OS Phase 4 native mobile interactions', () => {
  const shell = read('src/components/AppShell.tsx');
  const css = read('src/styles/mobile-native-interactions-2026.css');
  const main = read('src/main.tsx');
  const legacyMobileCss = read('src/styles/mobile-polish.css');
  const canonicalDock = read('src/styles/mobile-bottom-anchored-shell-2026.css');

  const grid = read('src/styles/app-shell-grid.css');

  it('tracks the keyboard-adjusted visual viewport without moving the dock into a portal', () => {
    expect(shell).toContain('window.visualViewport');
    expect(shell).toContain('--chat-visible-height');
    expect(shell).toContain('--chat-visible-top');
    expect(shell).toContain('--chat-visual-bottom-inset');
    expect(shell).toContain('focusin');
    expect(shell).toContain('focusout');
    expect(grid).toContain('.app-shell.is-touch-layout.is-mobile-keyboard-open');
    expect(grid).toContain('--mobile-visible-viewport-height');
    expect(grid).toContain('grid-row: 2');
    expect(canonicalDock).toContain('--cos-tab-height: 52px;');
    expect(canonicalDock).not.toContain('position: fixed');
    expect(shell).not.toContain('createPortal');
  });

  it('keeps one shared vertical page scroller and allows intentional horizontal touch regions', () => {
    expect(grid).toContain('.app-content');
    expect(grid).toContain('overflow-y: auto !important');
    expect(grid).toContain('overscroll-behavior-y: contain !important');
    expect(grid).toContain('-webkit-overflow-scrolling: touch !important');
    expect(grid).toContain('.overflow-x-auto');
    expect(grid).toContain('overflow-x: auto !important');
    expect(grid).toContain('touch-action: pan-x pan-y !important');
    expect(css).toContain('scroll-margin-block: 18px');
  });

  it('keeps chat in its own internal message scroller and the composer in the final flex row', () => {
    expect(css).toContain('.app-shell.is-chat-route .chat-composer');
    expect(css).toContain('.chat-composer [data-unsaved="true"]');
    expect(css).toContain('max-height: min(24dvh, 170px) !important');
    expect(read('src/styles/mobile-native-chat-viewport-fix-2026.css')).toContain('.app-shell.is-touch-layout.is-chat-route .chat-message-area');
    expect(grid).toContain('.chat-message-area');
    expect(grid).toContain('overflow-y: auto !important');
  });

  it('makes same-tab selection a scroll-to-top action instead of a duplicate route transition', () => {
    expect(shell).toContain('const sameRoute =');
    expect(shell).toContain("scroller?.scrollTo({ top: 0, left: 0, behavior: 'smooth' })");
    expect(shell).toContain('if (sameRoute)');
  });

  it('styles the outgoing route snapshot as a short-lived inert native transition', () => {
    expect(shell).toContain("snapshot.className = 'native-route-exit-snapshot'");
    expect(css).toContain('.native-route-exit-snapshot');
    expect(css).toContain('@keyframes cosRouteExit');
  });

  it('loads interaction fixes after the screen-level mobile layout', () => {
    const screens = main.indexOf("import './styles/mobile-native-screens-2026.css';");
    const interactions = main.indexOf("import './styles/mobile-native-interactions-2026.css';");
    expect(screens).toBeGreaterThan(-1);
    expect(interactions).toBeGreaterThan(screens);
  });
});
