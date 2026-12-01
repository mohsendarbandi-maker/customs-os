import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(__dirname,'..');
const component=fs.readFileSync(path.join(root,'src/components/CustomsDeclarationWorkflow.tsx'),'utf8');
const worker=fs.readFileSync(path.join(root,'worker/customs-declaration-workflow-api.ts'),'utf8');
const schema=fs.readFileSync(path.join(root,'supabase/migrations-cloudflare/0010_customs_declaration_workflow.sql'),'utf8');

describe('customs declaration workflow D1 audit history',()=>{
  it('loads event history from the same-origin D1 API',()=>{
    expect(component).not.toMatch(/supabase|@supabase/i);
    expect(component).toContain("d1WorkflowRequest(declarationId,'events')");
    expect(component).toContain('setHistory');
  });
  it('returns organization-scoped workflow events from the Worker',()=>{
    expect(worker).toContain('customs_declaration_workflow_events');
    expect(worker).toContain('profile.organization_id');
    expect(worker).toContain('READ_ROLES');
  });
  it('stores create, stage-change, save and rollback snapshots in D1',()=>{
    expect(schema).toContain("event_type IN ('created','stage_changed','saved','rollback')");
    expect(schema).toContain('previous_snapshot');
    expect(schema).toContain('snapshot');
    expect(schema).toContain('customs_declaration_workflow_events_after_insert');
    expect(schema).toContain('customs_declaration_workflow_events_after_update');
    expect(schema).toContain('customs_declaration_workflow_events_no_update');
  });
});
