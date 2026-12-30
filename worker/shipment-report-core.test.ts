import { describe, expect, it } from 'vitest';
import {
  buildShipmentReportData,
  classifyShipmentReportStatus,
  formatShipmentReport,
  type ShipmentReportData,
  type ShipmentReportDatabase,
  type ShipmentReportStatement,
} from './shipment-report-core';

class FixtureStatement implements ShipmentReportStatement {
  constructor(
    private readonly sql: string,
    private readonly shipment: Record<string, unknown>,
    private readonly checklist: Record<string, unknown>[],
    private readonly exitChecklist: Record<string, unknown>[],
  ) {}
  bind(..._values: unknown[]): ShipmentReportStatement {
    return this;
  }
  async first<T>(): Promise<T | null> {
    return this.sql.includes('FROM shipments s') ? this.shipment as unknown as T : null;
  }
  async all<T>(): Promise<{ results: T[] }> {
    if (this.sql.includes('FROM declaration_checklist_items')) return { results: this.checklist as unknown as T[] };
    if (this.sql.includes('FROM declaration_exit_checklist_items')) return { results: this.exitChecklist as unknown as T[] };
    return { results: [] };
  }
  async run(): Promise<{ meta?: { changes?: number } }> {
    return { meta: { changes: 0 } };
  }
}

class FixtureDatabase implements ShipmentReportDatabase {
  constructor(
    private readonly shipment: Record<string, unknown>,
    private readonly checklist: Record<string, unknown>[] = [],
    private readonly exitChecklist: Record<string, unknown>[] = [],
  ) {}
  prepare(sql: string): ShipmentReportStatement {
    return new FixtureStatement(sql, this.shipment, this.checklist, this.exitChecklist);
  }
}

const shipment = (permitStatus: string): Record<string, unknown> => ({
  shipment_id: 'shipment-1',
  display_name: 'محموله آزمایشی',
  bill_of_lading_no: 'BL-100',
  shipping_line: 'خط کشتیرانی',
  finance_status: 'not_ready',
  ship_passed: 0,
  client_name: 'صاحب کالا',
  case_number: 'CASE-1',
  warehouse_receipt_no: 'WR-1',
  declaration_id: 'declaration-1',
  kottaj_number: 'K-100',
  declaration_date: '2026-12-29',
  customs_regime: 'import_definitive',
  customs_path: 'red',
  customs_office_name: 'گمرک نمونه',
  customs_office_code: '123',
  cargo_description: 'شرح محموله',
  tariff_code: '7208',
  sata_code: 'SATA-100',
  total_duties_irr: 100000,
  evaluation_state: JSON.stringify({ status: 'completed', evaluator_number: '007' }),
  expertise_state: JSON.stringify({
    appointment_status: 'scheduled',
    standard: { expert_review: 'pending', inspection_status: 'not_requested' },
  }),
  cashier_state: JSON.stringify({ method: 'pending' }),
  loading_permit_state: JSON.stringify({ tax_permission_status: 'pending' }),
  exit_state: JSON.stringify({
    loading_permission_status: permitStatus,
    financial_registration_status: 'pending',
  }),
  port_charges_state: JSON.stringify({}),
});

describe('shipment report checklist formatter', () => {
  it('maps workflow values to the report status categories', () => {
    expect(classifyShipmentReportStatus('completed')).toBe('done');
    expect(classifyShipmentReportStatus('in_progress')).toBe('progress');
    expect(classifyShipmentReportStatus('pending')).toBe('pending');
    expect(classifyShipmentReportStatus('blocked')).toBe('blocker');
    expect(classifyShipmentReportStatus('unknown_value')).toBeNull();
  });

  it('renders the HTML report format with the same four status headings and hides notes by default', () => {
    const data: ShipmentReportData = {
      reportDate: '۱۴۰۵/۱۰/۰۹',
      shipment: {
        id: 'shipment-1', displayName: 'محموله آزمایشی', billOfLadingNo: 'BL-100',
        shippingLine: 'خط کشتیرانی', clientName: 'صاحب کالا', caseNumber: 'CASE-1',
        warehouseReceiptNo: 'WR-1', warehouseReceiptDate: null,
        customsOfficeName: 'گمرک نمونه', customsOfficeCode: '123',
        kottajNumber: 'K-100', declarationDate: '2026-12-29', customsPath: 'red',
        customsRegime: 'import_definitive', cargoDescription: 'شرح محموله', tariffCode: '7208',
        sataCode: 'SATA-100', totalDutiesIrr: 100000, customsValueIrr: null,
        importDutyRate: null, importDutyIrr: null, vatIrr: null, totalPayableIrr: null,
        financeStatus: 'not_ready', finalSettlementStatus: null, finalSettlementAmountIrr: null,
        shipPassed: false, declarationId: 'declaration-1',
        registrationOrderNo: null, registrationOrderDate: null, registrationOrderStatus: null,
        paymentInstrumentCode: null, vesselType: null, unloadingDate: null,
        releaseStatus: null, releaseInvoiceNo: null, releaseInvoiceDate: null,
        releaseInvoicePaymentStatus: null, transportDocumentsStatus: null,
        electronicReleaseNo: null, invoiceAmount: null, invoiceCurrency: null,
        originCountry: null, transactionCountry: null, inspectorNumber: null,
        currentStatus: 'loaded', nextAction: null,
      },
      milestones: { declared: true, permitIssued: false },
      items: [
        { key: 'customs:declaration', title: 'اظهارنامه', category: 'done', phase: 'customs' },
        { key: 'customs:standard', title: 'استاندارد', category: 'progress', phase: 'customs', note: 'توضیح داخلی' },
        { key: 'exit:financial', title: 'ثبت مالی', category: 'pending', phase: 'exit' },
        { key: 'customs:blocker', title: 'نقص سند', category: 'blocker', phase: 'customs' },
      ],
    };
    const report = formatShipmentReport(data);
    expect(report).toContain('📋 گزارش محموله');
    expect(report).toContain('اظهار شد');
    expect(report).toContain('✅ انجام شده');
    expect(report).toContain('🔄 در حال انجام');
    expect(report).toContain('⏳ در انتظار اقدام');
    expect(report).toContain('⚠️ موانع / نیازمند پیگیری');
    expect(report).not.toContain('توضیح داخلی');
    expect(formatShipmentReport(data, { statuses: ['progress'], showNotes: true })).toContain('توضیح داخلی');
    expect(formatShipmentReport(data, { statuses: ['progress'] })).not.toContain('اظهار شد');
  });

  it('reads live D1 checklist items until the permit is issued, then replaces customs details with one milestone', async () => {
    const checklist = [
      { item_key: 'standard', item_label: 'آیتم چک‌لیست استاندارد', completed: 0, note: 'در انتظار نتیجه', sort_order: 1, is_active: 1 },
    ];
    const exitChecklist = [
      { item_key: 'warehouse_invoice_initial', completed: 0 },
    ];
    const beforePermit = await buildShipmentReportData(
      new FixtureDatabase(shipment('pending'), checklist, exitChecklist),
      'org-1',
      'shipment-1',
    );
    expect(beforePermit).not.toBeNull();
    expect(beforePermit?.items.some(item => item.title === 'آیتم چک‌لیست استاندارد')).toBe(true);
    expect(beforePermit?.items.some(item => item.title === 'ارزیابی کالا')).toBe(true);
    expect(beforePermit?.items.some(item => item.title === 'پروانه شد')).toBe(false);

    const afterPermit = await buildShipmentReportData(
      new FixtureDatabase(shipment('approved'), checklist, exitChecklist),
      'org-1',
      'shipment-1',
    );
    expect(afterPermit).not.toBeNull();
    expect(afterPermit?.milestones.permitIssued).toBe(true);
    expect(afterPermit?.items.some(item => item.title === 'پروانه شد')).toBe(true);
    expect(afterPermit?.items.some(item => item.title === 'آیتم چک‌لیست استاندارد')).toBe(false);
    expect(afterPermit?.items.some(item => item.title === 'ارزیابی کالا')).toBe(false);
    expect(afterPermit?.items.some(item => item.title === 'صورت‌حساب انبارداری اولیه')).toBe(true);
    expect(afterPermit?.items.some(item => item.title === 'وضعیت تسویه مالی')).toBe(true);
  });
});
