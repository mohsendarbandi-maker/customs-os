import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const automation = read('worker/shipment-report-automation.ts');
const migration = read('migrations/cloudflare-d1/0035_shipment_report_schedules.sql');
const gateway = read('worker/messenger-worker-gateway.ts');
const reportsApi = read('worker/shipment-reports-api.ts');
const reportPage = read('src/pages/ShipmentReportsPage.tsx');
const panel = read('src/components/ShipmentReportAutomationPanel.tsx');
const html = read('public/shipment-report.html');
const worker = read('worker/index.ts');
const wrangler = read('wrangler.jsonc');

describe('main-site shipment report automation', () => {
  it('supports independent shipment and company report types', () => {
    for (const type of [
      'one_shipment',
      'company_active',
      'company_today',
      'today_activity',
      'all_active',
      'company_overview',
      'milestone_board',
    ]) {
      expect(automation).toContain("'" + type + "'");
      expect(panel).toContain("'" + type + "'");
    }
    expect(automation).toContain('GROUP BY cl.id,cl.name');
    expect(automation).toContain("row.current_status).toLowerCase() !== 'completed'");
    expect(automation).toContain("selectedPhases.has('declaration')");
    expect(automation).toContain("selectedPhases.has('customs')");
    expect(automation).toContain("selectedPhases.has('exit')");
    expect(automation).toContain("selectedPhases.has('finance')");
    expect(automation).toContain("return lines.join('\\n')");
    expect(automation).toContain("COALESCE(s.client_id,c.client_id,cl.id)=cl.id");
  });

  it('counts workflow, checklist, documents, and tracking as activity in Tehran day boundaries', () => {
    expect(automation).toContain('customs_declaration_workflow_events');
    expect(automation).toContain('declaration_checklist_items');
    expect(automation).toContain('declaration_exit_checklist_items');
    expect(automation).toContain('customs_documents');
    expect(automation).toContain('shipment_documents');
    expect(automation).toContain('shipment_tracking_events');
    expect(automation).toContain("timeZone: 'Asia/Tehran'");
    expect(automation).toContain('last_activity_at >= window.start');
    expect(automation).toContain('last_activity_at < window.end');
  });

  it('keeps schedule configuration and delivery claims separate from operational checklist records', () => {
    expect(migration).toContain('messenger_worker_shipment_report_schedules');
    expect(migration).toContain('messenger_worker_shipment_report_schedule_runs');
    expect(migration).toContain('UNIQUE(schedule_id,report_date)');
    expect(migration).toContain("timezone TEXT NOT NULL DEFAULT 'Asia/Tehran'");
    expect(automation).toContain('attempt_count<6');
    expect(automation).toContain('shipment_report_schedule_runs');
    expect(automation).toContain("r.status IN ('sent','skipped')");
    expect(automation).toContain("r.status='failed' AND r.attempt_count>=6");
    expect(gateway).toContain("cron === '*/15 * * * *'");
    expect(wrangler).toContain('"*/15 * * * *"');
  });

  it('supports immediate Telegram delivery, per-company messages, and multiple quarter-hour schedules', () => {
    expect(automation).toContain("action === 'send'");
    expect(automation).toContain("action === 'create' || action === 'update'");
    expect(automation).toContain("action === 'toggle' || action === 'delete'");
    expect(automation).toContain('separateCompanies');
    expect(automation).toContain("send_time<=?");
    expect(panel).toContain('ارسال گزارش به تلگرام');
    expect(panel).toContain('افزودن زمان ارسال خودکار');
    expect(panel).toContain('ارسال گزارش هر شرکت در پیام جداگانه');
    expect(panel).toContain("step={900}");
  });

  it('previews and serves the HTML report template on the main website only', () => {
    expect(reportPage).toContain('ShipmentReportAutomationPanel');
    expect(panel).toContain('src="/shipment-report.html"');
    expect(panel).toContain('CUSTOMS_SHIPMENT_REPORT_RENDER');
    expect(html).toContain('اظهار شد');
    expect(html).toContain('پروانه شد');
    expect(html).toContain('درب خروج');
    expect(html).toContain('تسویه مالی');
    expect(html).toContain('CUSTOMS_SHIPMENT_REPORT_READY');
    expect(html).toContain('selectedPhases.includes');
    expect(html).toContain('payload.options?.includeChecklist===true');
    expect(worker).toContain("url.pathname === '/shipment-report.html'");
    expect(gateway).toContain('/api/messenger/shipment-report-automation');
    expect(reportsApi).toContain("url.pathname === PREFIX + '/digest'");
  });
});
