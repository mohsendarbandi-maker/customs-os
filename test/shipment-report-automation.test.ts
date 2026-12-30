import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');
const automation = read('worker/shipment-report-automation.ts');
const reportCore = read('worker/shipment-report-core.ts');
const migration = read('migrations/cloudflare-d1/0035_shipment_report_schedules.sql');
const gateway = read('worker/messenger-worker-gateway.ts');
const reportsApi = read('worker/shipment-reports-api.ts');
const reportPage = read('src/pages/ShipmentReportsPage.tsx');
const panel = read('src/components/ShipmentReportAutomationPanel.tsx');
const html = read('public/shipment-report.html');
const worker = read('worker/index.ts');
const wrangler = read('wrangler.jsonc');
const productionWorkflow = read('.github/workflows/deploy-production.yml');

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
    expect(automation).toContain("selectedPhases.has('customs')");
    expect(automation).toContain("'اظهار شده: '");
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
    expect(automation).toContain('customs_declaration_workflow w');
    expect(automation).toContain('shipment_customs_data x');
    expect(automation).toContain('registration_orders x');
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
    expect(automation).toContain("availableDestinations");
    expect(automation).toContain("Boolean(resolveMessengerSecret(env, platform, 'access'))");
    expect(automation).toContain("TELEGRAM_SEND_FAILED_");
    expect(automation).toContain("MESSENGER_ACCESS_SECRET_MISSING");
  });

  it('previews and serves the HTML report template on the main website only', () => {
    expect(reportPage).toContain('ShipmentReportAutomationPanel');
    expect(panel).toContain('src="/shipment-report.html"');
    expect(panel).toContain('متن آمادهٔ کپی و ارسال به واتساپ');
    expect(panel).toContain('https://wa.me/?text=');
    expect(panel).toContain('allow-modals allow-downloads');
    expect(reportPage).toContain('متن آمادهٔ کپی و ارسال به واتساپ');
    expect(reportPage).toContain('https://wa.me/?text=');
    expect(reportPage).toContain('allow-modals allow-downloads');
    expect(reportPage).toContain('document.execCommand(\'copy\')');
    expect(panel).toContain('document.execCommand(\'copy\')');
    expect(panel).toContain('CUSTOMS_SHIPMENT_REPORT_RENDER');
    expect(html).toContain('اظهار شد');
    expect(html).toContain('پروانه شد');
    expect(html).toContain('درب خروج');
    expect(html).toContain('تسویه مالی');
    expect(html).toContain('CUSTOMS_SHIPMENT_REPORT_READY');
    expect(html).toContain('selectedPhases.includes');
    expect(html).toContain('options.includeChecklist!==false');
    expect(html).toContain("const phases=[['pre','قبل از اظهار'],['customs','تشریفات گمرکی'],['exit','درب خروج'],['finance','تسویه مالی']]");
    expect(worker).toContain("url.pathname === '/shipment-report.html'");
    expect(gateway).toContain('/api/messenger/shipment-report-automation');
    expect(reportsApi).toContain("url.pathname === PREFIX + '/digest'");
  });
  it('uses the uploaded report schema with live D1 sources rather than backup sample records', () => {
    expect(reportCore).toContain("export type ShipmentReportPhase = 'pre' | 'customs' | 'exit' | 'finance'");
    expect(reportCore).toContain("pre: 'قبل از اظهار'");
    expect(reportCore).toContain("customs_documents");
    expect(reportCore).toContain("shipment_documents");
    expect(reportCore).toContain("shipment_customs_data");
    expect(reportCore).toContain("registration_orders");
    expect(reportCore).toContain("declaration_checklist_items");
    expect(reportCore).toContain("declaration_exit_checklist_items");
    expect(reportCore).toContain("final_settlement_status");
    expect(reportCore).toContain("customs_value_irr");
    expect(reportCore).toContain("import_duty_irr");
    expect(reportCore).toContain("vat_irr");
    expect(reportCore).toContain("total_payable_irr");
    expect(reportCore).toContain("payment_instrument_code");
    expect(reportCore).toContain("item.key");
    expect(reportCore).toContain("options.items[item.key] === false");
    expect(reportCore).toContain("options.order");
    expect(reportCore).toContain("STATUS_LABELS");
    expect(automation).toContain("fields?: Record<string, boolean>");
    expect(automation).toContain("companyFields?: Record<string, boolean>");
    expect(automation).toContain("statusFilter");
    expect(automation).toContain("options.items[entry.key] !== false");
    expect(reportsApi).toContain("companyFields: options.companyFields");
    expect(reportsApi).toContain("items: options.items");
    expect(reportsApi).toContain("order: options.order");
    expect(productionWorkflow).toContain("jq -cn --arg sql");
    expect(productionWorkflow).not.toContain("\\\\u0027");
  });

  it('renders the same report template for a single shipment, digest preview, and scheduled message', () => {
    expect(reportPage).toContain("CUSTOMS_SHIPMENT_REPORT_RENDER");
    expect(reportPage).toContain("src=\"/shipment-report.html\"");
    expect(panel).toContain("fields:JSON.stringify(fields)");
    expect(panel).toContain("companyFields:JSON.stringify(companyFields)");
    expect(panel).toContain("items:JSON.stringify(itemVisibility)");
    expect(panel).toContain("order:JSON.stringify(itemOrder)");
    expect(panel).toContain("defaultCompanyFields");
    expect(panel).toContain("وضعیت‌ها و آیتم‌های چک‌لیست");
    expect(panel).toContain("ارسال گزارش به تلگرام / بله");
    expect(html).toContain("قبل از اظهار");
    expect(html).toContain("options.companyFields");
    expect(html).toContain("itemVisibility[item.key]!==false");
    expect(html).toContain("options.order");
    expect(html).toContain("shipment.customsValueIrr");
    expect(html).toContain("shipment.importDutyIrr");
    expect(html).toContain("shipment.totalPayableIrr");
    expect(html).toContain("let items=allItems.filter");
    expect(html).toContain("payload.options");
  });

});
