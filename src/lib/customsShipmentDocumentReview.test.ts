import { describe, expect, it } from 'vitest';
import { buildCustomsShipmentDocumentReview } from './customsShipmentDocumentReview';

const doc = (id: string, document_type: string, document_name = document_type, file_asset_id: string | null = 'asset-' + id) => ({
  id, document_type, document_name, original_file_name: document_name + '.pdf', file_asset_id, source: 'shipment_documents',
});

describe('customs shipment document review', () => {
  it('recognizes the eight required document groups without requiring optional documents', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [
        doc('1', 'BILL_OF_LADING'),
        doc('2', 'DELIVERY_ORDER'),
        doc('3', 'ELECTRONIC_MANIFEST'),
        doc('4', 'WAREHOUSE_RECEIPT', 'قبض انبار'),
        doc('5', 'PROFORMA_INVOICE'),
        doc('6', 'COMMERCIAL_INVOICE'),
        doc('7', 'IMPORT_LICENSE', 'مجوز ثبت سفارش'),
        doc('8', 'PACKING_LIST'),
      ],
      evidence: [],
    });

    expect(report.receivedRequiredCount).toBe(8);
    expect(report.archivedRequiredCount).toBe(8);
    expect(report.optionalDocuments.filter(item => !item.present).map(item => item.id))
      .toEqual(['insurance', 'inspection', 'payment_instrument', 'sata']);
  });

  it('does not classify a proforma as a commercial invoice', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [doc('p', 'PROFORMA_INVOICE', 'Proforma Invoice')],
      evidence: [],
    });

    expect(report.requiredDocuments.find(item => item.id === 'proforma_invoice')?.present).toBe(true);
    expect(report.requiredDocuments.find(item => item.id === 'commercial_invoice')?.present).toBe(false);
  });

  it('reports documents without a Telegram archive asset separately from missing documents', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [doc('bl', 'BILL_OF_LADING', 'بارنامه', null)],
      evidence: [],
    });

    const bill = report.requiredDocuments.find(item => item.id === 'bill_of_lading');
    expect(bill?.present).toBe(true);
    expect(bill?.archivedCount).toBe(0);
    expect(report.receivedRequiredCount).toBe(1);
    expect(report.archivedRequiredCount).toBe(0);
  });

  it('flags different values recorded from two different source documents', () => {
    const documents = [doc('a', 'COMMERCIAL_INVOICE', 'فاکتور تجاری'), doc('b', 'PACKING_LIST', 'پکینگ لیست')];
    const report = buildCustomsShipmentDocumentReview({
      documents,
      evidence: [
        { document_id: 'a', document_source: 'shipment_documents', field_key: 'packageCount', extracted_value: '81', verification_status: 'pending' },
        { document_id: 'b', document_source: 'shipment_documents', field_key: 'packageCount', extracted_value: '۸۰', verification_status: 'pending' },
      ],
    });

    expect(report.crossDocumentConflicts).toEqual([
      expect.objectContaining({ fieldKey: 'packageCount', values: expect.arrayContaining([
        expect.objectContaining({ value: '81' }),
        expect.objectContaining({ value: '۸۰' }),
      ]) }),
    ]);
  });

  it('does not report a conflict when different numeral scripts represent the same value', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [doc('a', 'COMMERCIAL_INVOICE'), doc('b', 'PACKING_LIST')],
      evidence: [
        { document_id: 'a', document_source: 'shipment_documents', field_key: 'packageCount', extracted_value: '۸۱', verification_status: 'pending' },
        { document_id: 'b', document_source: 'shipment_documents', field_key: 'packageCount', extracted_value: '81', verification_status: 'pending' },
      ],
    });

    expect(report.crossDocumentConflicts).toHaveLength(0);
  });

  it('does not call two values from the same PDF a cross-document conflict', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [doc('a', 'COMMERCIAL_INVOICE')],
      evidence: [
        { document_id: 'a', document_source: 'shipment_documents', field_key: 'invoiceAmount', extracted_value: '100', verification_status: 'pending' },
        { document_id: 'a', document_source: 'shipment_documents', field_key: 'invoiceAmount', extracted_value: '200', verification_status: 'pending' },
      ],
    });

    expect(report.crossDocumentConflicts).toHaveLength(0);
  });

  it('counts source review states without modifying them', () => {
    const report = buildCustomsShipmentDocumentReview({
      documents: [],
      evidence: [
        { field_key: 'regNumber', verification_status: 'pending' },
        { field_key: 'regDate', verification_status: 'confirmed' },
        { field_key: 'sataCode', verification_status: 'no_source' },
      ],
    });

    expect(report.evidenceCounts).toEqual({ pending: 1, reviewed: 1, withoutSource: 1 });
  });
});
