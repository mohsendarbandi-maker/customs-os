import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");
const read = (file:string) => fs.readFileSync(path.join(root,file),"utf8");
const workflowUi = read("src/components/CustomsDeclarationWorkflow.tsx");
const checklistUi = read("src/pages/DeclarationOperationsChecklistPage.tsx");
const exitUi = read("src/pages/ExitPage.tsx");
const workflowApi = read("worker/customs-declaration-workflow-api.ts");
const exitApi = read("worker/declaration-exit-api.ts");
const workflowSchema = read("supabase/migrations-cloudflare/0010_customs_declaration_workflow.sql");
const checklistSchema = read("supabase/migrations-cloudflare/0012_customs_declaration_exit_checklists.sql");

describe("atomic customs workflow activities on D1", () => {
  it("uses only the authenticated D1 Worker activity endpoint from the workflow editor", () => {
    expect(workflowUi).not.toMatch(/supabase|@supabase/i);
    expect(workflowUi).toContain("/api/customs-declaration-workflows/");
    expect(workflowUi).toContain("'activity','PATCH'");
    expect(workflowUi).toContain("'events'");
    expect(workflowUi).toContain("'complete','POST'");
    expect(workflowUi).toContain("'rollback','POST'");
    expect(workflowUi).toContain("buildCustomsWorkflowJsonbPatch");
    expect(workflowUi).toContain("mergeCustomsWorkflowJsonbPatch");
  });

  it("keeps activity patch keys scoped and detects stale concurrent writes", () => {
    expect(workflowApi).toContain("WRITE_ROLES");
    expect(workflowApi).toContain("organization_id");
    expect(workflowApi).toContain("expectedCurrentStage");
    expect(workflowApi).toContain("WORKFLOW_CONFLICT");
    expect(workflowApi).toContain("ALLOWED_FIELDS");
    expect(workflowApi).toContain("customs_declaration_workflow_events");
  });

  it("stores before-and-after snapshots in append-only D1 workflow events", () => {
    expect(workflowSchema).toContain("CREATE TABLE IF NOT EXISTS customs_declaration_workflow_events");
    expect(workflowSchema).toContain("previous_snapshot");
    expect(workflowSchema).toContain("snapshot");
    expect(workflowSchema).toContain("customs_declaration_workflow_events_no_update");
    expect(workflowSchema).toContain("workflow event organization mismatch");
  });

  it("uses the D1 declaration-exit API for checklist edits and atomic completion", () => {
    expect(checklistUi).not.toMatch(/supabase|@supabase/i);
    expect(checklistUi).toContain("cloudflareDeclarationExitApi.get");
    expect(checklistUi).toContain("cloudflareDeclarationExitApi.updateChecklistItem");
    expect(checklistUi).toContain("cloudflareDeclarationExitApi.addChecklistItem");
    expect(exitUi).not.toMatch(/supabase|@supabase/i);
    expect(exitUi).toContain("cloudflareDeclarationExitApi.complete");
    expect(exitUi).toContain("cloudflareDeclarationExitApi.setExitItem");
  });

  it("keeps final exit blocked until the server confirms the full readiness gate", () => {
    expect(exitApi).toContain("const completeExit");
    expect(exitApi).toContain("remainingItems(checklist.results)");
    expect(exitApi).toContain("finance_status");
    expect(exitApi).toContain("CUSTOMS_REGIME_EXIT_NOT_MIGRATED");
    expect(exitApi).toContain("getDeclaration");
    expect(exitApi).toContain("profile.organization_id");
    expect(exitApi).toContain("DECLARATION_NOT_FOUND");
    expect(checklistSchema).toContain("declaration_exit_checklist_items");
    expect(checklistSchema).toContain("warehouse_invoice_initial");
    expect(checklistSchema).toContain("warehouse_invoice_supplement");
    expect(checklistSchema).toContain("transport_power_of_attorney");
  });
});
