import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');

describe('maritime six-screen mobile reference', () => {
  const main = read('src/main.tsx');
  const design = read('src/styles/mobile-reference-final.css');
  const dashboard = read('src/pages/DesktopHomePage.tsx');
  const shipmentCards = read('src/components/LatestShipmentStatuses.tsx');
  const shipmentForm = read('src/pages/ShipmentFirstPage.tsx');
  const shipmentDetail = read('src/pages/FinanceShipmentPage.tsx');
  const showcase = read('src/pages/ShipmentShowcasePage.tsx');
  const chat = read('src/features/chat/ChatPage.tsx');
  const reminders = read('src/features/reminders/RemindersPage.tsx');
  const reminderTimeline = read('src/styles/reminders-timeline.css');
  const settings = read('src/pages/SettingsEnterprisePage.tsx');

  it('loads the maritime reference layer after the premium override layer', () => {
    expect(main.indexOf("import './styles/mobile-reference-final.css';"))
      .toBeGreaterThan(main.indexOf("import './styles/mobile-app-premium.css';"));
  });

  it('restores the illustrated ocean dashboard and uses the signed-in profile greeting', () => {
    expect(design).toContain("url('/mobile-ocean-hero.svg')");
    expect(design).toContain('.mobile-ocean-highlight');
    expect(design).toContain('grid-template-columns:repeat(2,minmax(0,1fr))');
    expect(dashboard).toContain('سلام، {profile?.full_name');
  });

  it('renders vessel artwork and a five-stage operational rail in shipment cards', () => {
    expect(shipmentCards).toContain('shipment-premium-thumb');
    expect(shipmentCards).toContain('src="/mobile-ocean-hero.svg"');
    expect(shipmentCards).toContain('shipment-premium-steps');
    expect(design).toContain('.shipment-premium-thumb');
  });

  it('styles the live shipment registration stepper and white form surfaces', () => {
    expect(shipmentForm).toContain('shipment-mobile-stepper');
    expect(design).toContain('.shipment-first-page .shipment-mobile-stepper');
    expect(design).toContain('.shipment-first-page input');
  });

  it('clearly disables finance shipment detail until its D1 API exists', () => {
    expect(shipmentDetail).not.toContain('supabase');
    expect(shipmentDetail).toContain('CloudflareTransferNotice');
    expect(shipmentDetail).toContain('title="مالی محموله"');
  });

  it('hides the overdue tab and opens the reminders timeline on the Open tab by default', () => {
    expect(reminders).toContain("type Filter='open'|'done'|'all'");
    expect(reminders).toContain("useState<Filter>('open')");
    expect(reminders).not.toContain("['overdue','معوق']");
  });

  it('keeps reminder completion, edit and delete actions directly accessible on touch screens', () => {
    expect(reminders).toContain("aria-label={item.status==='done'?'بازکردن دوباره':'تکمیل یادآور'}");
    expect(reminders).toContain('aria-label="ویرایش"');
    expect(reminders).toContain('aria-label="حذف یادآور"');
    expect(reminders).toContain('min-h-9 min-w-9');
  });

  it('keeps the reminder search panel animated, keyboard-accessible, and explicitly clearable/closable', () => {
    expect(reminders).toContain('searchInputRef.current?.focus()');
    expect(reminders).toContain('searchPanelVisible');
    expect(reminders).toContain("className={'reminders-timeline-search-shell '+(searchPanelVisible?'is-open':'is-closing')}");
    expect(reminders).toContain('aria-label="پاک‌کردن جست‌وجو"');
    expect(reminders).toContain('aria-label="بستن جست‌وجو"');
    expect(reminderTimeline).toContain('.reminders-timeline-search-shell.is-closing');
    expect(reminderTimeline).toContain('prefers-reduced-motion:reduce');
  });

  it('exposes accessible loading, error, empty and live-count states in the timeline', () => {
    expect(reminders).toContain('aria-busy={list.isPending||stats.isPending}');
    expect(reminders).toContain('className="reminders-count-loading"');
    expect(reminders).toContain('aria-label="در حال بارگذاری یادآورها"');
    expect(reminders).toContain('role="alert" aria-live="assertive" className="reminders-timeline-error');
    expect(reminders).toContain('role="status" aria-live="polite" className="reminders-empty-state reminders-timeline-empty');
  });

  it('keeps the D1 reminders workspace styled alongside the D1 text chat', () => {
    expect(showcase).toContain('showcase-ship-icon');
    expect(chat).toContain('chat-message-area');
    expect(chat).toContain('CHAT_POLL_INTERVAL_MS');
    expect(chat).not.toContain('CloudflareTransferNotice');
    expect(reminders).toContain('reminders-timeline-screen');
    expect(reminders).toContain('cloudflareRemindersApi');
    expect(reminderTimeline).toContain('.reminders-timeline-card');
    expect(reminderTimeline).toContain('.reminders-timeline-tabs');
    expect(settings).toContain('/settings/messengers');
    expect(settings).not.toContain('visual-theme-options');
    expect(design).toContain('.shipment-showcase-page .showcase-card');
    expect(design).not.toContain('.visual-theme-option');
  });
});
