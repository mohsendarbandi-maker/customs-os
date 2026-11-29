import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('File Manager binary audit migration', () => {
  it('adds an audit ledger without changing file metadata or adding R2 bindings', () => {
    const migration = read('supabase/migrations-cloudflare/0010_file_manager_binary_verification.sql');
    const config = read('wrangler.migration-staging.jsonc');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS file_manager_binary_audit_runs');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS file_manager_binary_verification');
    expect(migration).toContain('sha256 TEXT');
    expect(migration).toContain('FOREIGN KEY (run_id)');
    expect(migration).not.toMatch(/INSERT INTO file_manager_files|UPDATE file_manager_files/);
    expect(config).not.toContain('r2_buckets');
  });

  it('provides a destructive rollback only for the two new audit tables', () => {
    const rollback = read('supabase/migrations-cloudflare/rollback/0010_file_manager_binary_verification.sql');
    expect(rollback).toContain('DROP TABLE IF EXISTS file_manager_binary_verification');
    expect(rollback).toContain('DROP TABLE IF EXISTS file_manager_binary_audit_runs');
    expect(rollback).not.toMatch(/DROP TABLE IF EXISTS file_manager_files|customs_documents|shipment_documents/);
  });

  it('protects the audit execution with the authenticated Staging owner session', () => {
    const worker = read('worker/migration-staging.ts');
    expect(worker).toContain("url.pathname === '/api/admin/migration/telegram-audit'");
    expect(worker).toContain('if (!isSameOrigin(request, url))');
    expect(worker).toContain('const account = await getAuthenticatedAccount(request, env);');
    expect(worker).toContain('handleFileArchiveBinaryAudit(request, env, url, account.profile.organization_id)');
    expect(worker).toContain("url.pathname === '/migration/file-audit-summary'");
    expect(worker).toContain('handleFileArchiveBinaryAuditSummary(env.MIGRATION_DB');
  });
});
