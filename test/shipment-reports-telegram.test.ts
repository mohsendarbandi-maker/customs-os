import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const reportPage = read('src/pages/ShipmentReportsPage.tsx');
const reportApi = read('worker/shipment-reports-api.ts');
const reportCore = read('worker/shipment-report-core.ts');
const gateway = read('worker/messenger-worker-gateway.ts');
const migration = read('migrations/cloudflare-d1/0034_shipment_workflow_telegram_reports.sql');
const messengerSettings = read('src/pages/MessengerIntegrationsPage.tsx');
const wrangler = read('wrangler.jsonc');

describe('main-site shipment reports', () => {
  it('uses the main D1 report API instead of the standalone HTML report or Supabase', () => {
    expect(reportPage).toContain('/api/shipment-reports');
    expect(reportPage).not.toContain("from '../lib/supabase'");
    expect(reportPage).not.toContain('localStorage');
    expect(reportApi).toContain('profile.organization_id');
    expect(reportApi).toContain('sameOrigin(request,url)');
    expect(reportCore).toContain('FROM customs_declarations d2');
    expect(reportCore).toContain('FROM declaration_checklist_items');
  });

  it('formats the same four status groups and summarizes the declaration and permit milestones', () => {
    expect(reportCore).toContain('✅ انجام شده');
    expect(reportCore).toContain('🔄 در حال انجام');
    expect(reportCore).toContain('⏳ در انتظار اقدام');
    expect(reportCore).toContain('⚠️ موانع / نیازمند پیگیری');
    expect(reportCore).toContain("addItem(items, 'declaration:record', 'اظهارنامه', 'done', 'customs'");
    expect(reportCore).toContain("data.milestones.declared ? 'اظهار شد'");
    expect(reportCore).toContain("addItem(items, 'customs:permit', 'پروانه شد', 'done', 'customs'");
    expect(reportCore).toContain("text(exit.loading_permission_status) === 'approved'");
  });

  it('keeps Telegram shipment reports opt-in and separate from the existing daily report', () => {
    expect(migration).toContain('shipment_report_enabled INTEGER NOT NULL DEFAULT 0');
    expect(migration).toContain('UNIQUE (messenger_chat_id,shipment_id,report_date)');
    expect(gateway).toContain("ch.purpose='daily_report' AND ch.shipment_report_enabled=1");
    expect(gateway).toContain('claimMessengerShipmentReport');
    expect(gateway).toContain('formatShipmentReport(data)');
    expect(gateway).toContain('processMessengerShipmentReports');
    expect(messengerSettings).toContain('shipmentReportEnabled');
    expect(messengerSettings).toContain('همه محموله‌های فعال سازمان');
    expect(wrangler).toContain('"30 11 * * *"');
    expect(wrangler).toContain('"CRON_MESSENGER_DAILY_REPORT_ENABLED": "false"');
    expect(wrangler).toContain('"CRON_MESSENGER_SHIPMENT_REPORT_ENABLED": "true"');
  });
});
