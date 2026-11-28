import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const studio = read('src/pages/PdfStudioPage.tsx');
const shipment = read('src/pages/ShipmentFirstPage.tsx');
const transfer = read('src/lib/appFileTransfer.ts');

describe('Shipment registration and PDF Studio hand-off', () => {
  it('keeps shipment registration independent from PDF Studio until Cloudflare file upload is migrated', () => {
    expect(shipment).not.toContain('createAppFileTransfer');
    expect(shipment).not.toContain('consumeAppFileTransferWithContext');
    expect(shipment).not.toContain('supabase.storage');
    expect(shipment).toContain('در حال انتقال به Cloudflare · مرحله ۵');
    expect(studio).toContain('consumeAppFileTransferWithContext');
  });

  it('keeps the existing PDF Studio page editor capabilities available to shipment documents', () => {
    expect(studio).toContain('page.thumbnail');
    expect(studio).toContain('onDropPage');
    expect(studio).toContain('movePage(index, -1)');
    expect(studio).toContain('rotateSelected');
    expect(studio).toContain('removeSelected');
    expect(studio).toContain('const createPdfBytes = async');
  });

  it('does not advertise a shipment PDF round-trip before its Cloudflare file endpoint exists', () => {
    expect(shipment).not.toContain("consumeAppFileTransferWithContext(transferId,'shipment')");
    expect(shipment).not.toContain('restored.filter(');
    expect(shipment).toContain('در حال انتقال به Cloudflare · مرحله ۵');
  });

  it('preserves older transfer callers while adding typed transfer context', () => {
    expect(transfer).toContain("'shipment'");
    expect(transfer).toContain('export async function consumeAppFileTransferWithContext');
    expect(transfer).toContain('export async function consumeAppFileTransfer(');
    expect(transfer).toContain('return transfer.files');
  });
});
