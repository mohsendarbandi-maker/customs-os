import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const authApi = fs.readFileSync(path.join(root, 'worker/auth-api.ts'), 'utf8');

describe('D1 role-aware credential authentication', () => {
  it('accepts only the six application roles when a valid D1 credential exists', () => {
    expect(authApi).toContain("new Set(['owner', 'admin', 'broker', 'accountant', 'warehouse', 'client'])");
    expect(authApi).toContain('D1_AUTHENTICATABLE_ROLES.has(credential.role)');
    expect(authApi).toContain('D1_AUTHENTICATABLE_ROLES.has(row.role)');
  });

  it('loads the real client and phone relationships from the D1 profile', () => {
    expect(authApi).toContain('p.role, p.client_id, p.full_name, p.phone, p.is_active');
    expect(authApi).not.toContain('NULL AS client_id');
    expect(authApi).not.toContain('NULL AS phone');
  });

  it('keeps credential proof and active-profile checks mandatory', () => {
    expect(authApi).toContain('verifyPasswordProof(');
    expect(authApi).toContain('(credential.is_active === true || credential.is_active === 1)');
    expect(authApi).toContain('challengeConsumed');
    expect(authApi).toContain('challenge.user_id === credential.user_id');
  });
});
