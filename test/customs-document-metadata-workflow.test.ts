import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const page = fs.readFileSync(path.resolve(__dirname, "../src/pages/CustomsDocumentManagerPage.tsx"), "utf8");
const migration = fs.readFileSync(path.resolve(__dirname, "../supabase/migrations/20261118113000_shipment_document_independent_invoice_metadata.sql"), "utf8");

describe("independent shipment document metadata migration boundary", () => {
  it("preserves the canonical schema for independent document metadata", () => {
    expect(migration).toContain("add column if not exists document_type text");
    expect(migration).toContain("add column if not exists document_number text");
    expect(migration).toContain("add column if not exists issue_date date");
    expect(migration).toContain("add column if not exists issue_date_shamsi text");
    expect(migration).toContain("add column if not exists invoice_amount numeric");
    expect(migration).toContain("add column if not exists invoice_currency text");
  });

  it("disables legacy document metadata writes until a D1 document API is available", () => {
    expect(page).not.toContain("supabase");
    expect(page).not.toContain("AddReminderButton");
    expect(page).toContain("CloudflareTransferNotice");
    expect(page).toContain('title="مدیریت اسناد گمرکی"');
  });
});
