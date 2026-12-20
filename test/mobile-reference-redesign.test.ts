import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const referenceCss = read('src/styles/mobile-reference-redesign.css');
const main = read('src/main.tsx');
const shell = read('src/components/AppShell.tsx');
const detail = read('src/pages/CaseStagePage.tsx');
const transfer = read('src/components/CloudflareTransferNotice.tsx');
const shipment = read('src/pages/ShipmentFirstPage.tsx');
const shellGrid = read('src/styles/app-shell-grid.css');

describe('reference-led ocean mobile redesign', () => {
  it('loads the reference layer after the native mobile foundation', () => {
    expect(main).toContain("import './styles/mobile-reference-redesign.css';");
    expect(main.indexOf("import './styles/mobile-reference-redesign.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/mobile-native-workspace.css';"));
  });

  it('uses the unified five-tab RTL order: home, reminders, operations, chat, more', () => {
    const dock = shell.slice(shell.indexOf('aria-label="پیمایش اصلی برنامه"'));
    const labels = ['خانه', 'یادآورها', 'عملیات', 'چت', 'بیشتر'];
    let previous = -1;
    for (const label of labels) {
      const index = dock.indexOf('<span>' + label + '</span>');
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
    expect(shell).toContain('data-route={location.pathname}');
  });

  it('defines the ocean hero, light cards, safe-area dock and reference page treatments', () => {
    expect(referenceCss).toContain('.customs-home::before');
    expect(referenceCss).toContain('var(--mobile-paper)');
    expect(referenceCss).not.toContain('.app-mobile-dock');
    expect(shellGrid).toContain('.app-mobile-dock.native-bottom-tabs');
    expect(shellGrid).toContain('grid-row: 3');
    expect(referenceCss).toContain('.reminders-app-standalone');
    expect(referenceCss).toContain('.chat-standalone');
    expect(referenceCss).not.toContain('.visual-theme-options');
    expect(referenceCss).toContain('.shipment-detail-page');
    expect(shipment).toContain('className="shipment-mobile-stepper"');
    expect(shipment).toContain('اطلاعات پایه');
    expect(shipment).toContain('تأیید نهایی');
  });

  it('keeps the case detail view on the read-only Cloudflare D1 API', () => {
    expect(detail).not.toMatch(/supabase|@supabase/i);
    expect(detail).toContain('cloudflareCasesApi.list');
    expect(detail).toContain('cloudflareCasesApi.get');
    expect(detail).toContain('بازکردن عملیات محموله');
    expect(transfer).toContain('در حال انتقال به Cloudflare');
  });
});
