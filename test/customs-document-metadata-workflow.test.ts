import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const page = fs.readFileSync(path.resolve(__dirname, "../src/pages/CustomsDocumentManagerPage.tsx"), "utf8");
const api = fs.readFileSync(path.resolve(__dirname, "../worker/pre-declaration-api.ts"), "utf8");
const migration = fs.readFileSync(path.resolve(__dirname, "../supabase/migrations/20261118113000_shipment_document_independent_invoice_metadata.sql"), "utf8");

describe("independent shipment document metadata workflow", () => {
  it("stores document identity metadata on the canonical D1 document row", () => {
    expect(migration).toContain("add column if not exists document_type text");
    expect(migration).toContain("add column if not exists document_number text");
    expect(migration).toContain("add column if not exists issue_date date");
    expect(migration).toContain("add column if not exists issue_date_shamsi text");
    expect(migration).toContain("add column if not exists invoice_amount numeric");
    expect(migration).toContain("add column if not exists invoice_currency text");
    expect(api).toContain("UPDATE shipment_documents SET document_type=?");
  });

  it("keeps Gregorian and Jalali date entry independent and does not auto-convert", () => {
    expect(page).toContain("issueDate:metadataForm.issue_date||null");
    expect(page).toContain("issueDateShamsi:metadataForm.issue_date_shamsi.trim()||null");
    expect(page).toContain('type="date"');
    expect(page).toContain("تاریخ میلادی");
    expect(page).toContain("تاریخ شمسی");
  });

  it("persists extracted suggestions and extraction status through the authenticated D1 API", () => {
    expect(page).toContain("'/api/pre-declaration/'+encodeURIComponent(shipmentId)+'/extractions'");
    expect(page).toContain("status:'processing'");
    expect(page).toContain("status:'completed'");
    expect(page).toContain("fields:rows,result:parsed");
    expect(api).toContain("INSERT INTO shipment_document_extractions");
    expect(api).toContain("UPDATE shipment_documents SET extraction_status");
    expect(page).not.toContain("supabase.");
  });

  it("synchronizes File Manager's inferred document type when metadata is saved", () => {
    expect(page).toContain("documentType:d.document_type||inferType(fileName(d))");
    expect(api).toContain("UPDATE file_manager_files SET document_type=?");
    expect(page).toContain("uploadCloudflareFileManagerFile");
  });
});
