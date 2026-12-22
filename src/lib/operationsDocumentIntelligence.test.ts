import { describe, expect, it } from 'vitest';
import {
  buildShipmentDocumentDisplayName,
  getDocumentExtractionProfile,
  OPERATIONS_DOCUMENT_FIELDS,
  DOCUMENT_TYPE_OPTIONS,
} from './operationsDocumentIntelligence';

describe('operations document intelligence profiles', () => {
  it('builds a type-specific display name and preserves the source file extension', () => {
    expect(buildShipmentDocumentDisplayName('BILL_OF_LADING', 'raw upload 123.PDF', {
      billOfLading: 'BL-88', ownerName: 'صاحب کالا', vesselName: 'کشتی',
    })).toBe('بارنامه - BL-88 - صاحب کالا - کشتی.PDF');
  });
  it('exposes canonical document types and mapped stage fields', () => {
    expect(DOCUMENT_TYPE_OPTIONS.some(item => item.value === 'WAREHOUSE_RECEIPT')).toBe(true);
    expect(OPERATIONS_DOCUMENT_FIELDS.preDeclaration.some(([key]) => key === 'warehouseReceiptNo')).toBe(true);
  });
  it('aggregates field mappings and instructions across samples of the same document type and stage', () => {
    const profile = getDocumentExtractionProfile([
      { document_type: 'WAREHOUSE_RECEIPT', features: { extractionProfile: { stage: 'preDeclaration', fields: ['warehouseReceiptNo'], instructions: 'شماره قبض را بخوان' } } },
      { document_type: 'WAREHOUSE_RECEIPT', features: { extractionProfile: { stage: 'preDeclaration', fields: ['warehouseReceiptDate', 'warehouseReceiptNo'], instructions: 'تاریخ را بخوان' } } },
      { document_type: 'BILL_OF_LADING', features: { extractionProfile: { stage: 'shipment', fields: ['billOfLading'] } } },
    ], 'WAREHOUSE_RECEIPT', 'preDeclaration');
    expect(profile?.fields.sort()).toEqual(['warehouseReceiptDate', 'warehouseReceiptNo']);
    expect(profile?.instructions).toContain('شماره قبض را بخوان');
    expect(profile?.instructions).toContain('تاریخ را بخوان');
  });
});
