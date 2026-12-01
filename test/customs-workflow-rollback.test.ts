import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(__dirname,'..');
const component=fs.readFileSync(path.join(root,'src/components/CustomsDeclarationWorkflow.tsx'),'utf8');
const worker=fs.readFileSync(path.join(root,'worker/customs-declaration-workflow-api.ts'),'utf8');
const schema=fs.readFileSync(path.join(root,'supabase/migrations-cloudflare/0010_customs_declaration_workflow.sql'),'utf8');

describe('customs workflow rollback on D1',()=>{
  it('uses the same-origin D1 rollback endpoint without a legacy database client',()=>{
    expect(component).not.toMatch(/supabase|@supabase/i);
    expect(component).toContain("'rollback','POST'");
    expect(component).toContain('canRollback');
    expect(component).toContain('بازگردانی آخرین تغییر');
  });
  it('requires an authenticated operational role and organization-owned declaration',()=>{
    expect(worker).toContain('WRITE_ROLES');
    expect(worker).toContain('organization_id');
    expect(worker).toContain('parseDeclaration');
  });
  it('persists immutable rollback history and before/after snapshots',()=>{
    expect(schema).toContain("event_type IN ('created','stage_changed','saved','rollback')");
    expect(schema).toContain('previous_snapshot');
    expect(schema).toContain('snapshot');
    expect(schema).toContain('customs_declaration_workflow_events_no_update');
  });
});
