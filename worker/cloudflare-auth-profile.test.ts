import { describe, expect, it } from 'vitest';
import {
  resolveCloudflareAuthProfile,
  type CloudflareAppDatabase,
  type CloudflareAppD1Statement,
} from './cloudflare-auth-profile';

describe('Cloudflare D1 profile schema compatibility', () => {
  it('accepts the __Host session cookie and selects only columns present in the imported profiles table', async () => {
    const queries: string[] = [];
    const database = {
      prepare(sql: string) {
        queries.push(sql);
        const statement = {
          bind(..._values: unknown[]) {
            return statement;
          },
          async first<T>() {
            if (sql.includes('FROM customs_admin_sessions')) {
              return {
                user_id: 'synthetic-owner-user-id',
                session_id: 'synthetic-session-id',
                expires_at: '2999-01-01T00:00:00.000Z',
                revoked_at: null,
              } as T;
            }
            if (sql.includes('FROM profiles')) {
              return {
                id: 'synthetic-owner-user-id',
                organization_id: 'synthetic-organization-id',
                role: 'owner',
                is_active: 1,
              } as T;
            }
            return null;
          },
          async all<T>() { return { results: [] as T[] }; },
          async run() { return { meta: { changes: 0 } }; },
        };
        return statement as unknown as CloudflareAppD1Statement;
      },
      async batch() { return []; },
    } as unknown as CloudflareAppDatabase;

    const response = await resolveCloudflareAuthProfile(
      new Request('https://staging.example.com/api/test', {
        headers: { cookie: '__Host-customs_os_session=' + 'a'.repeat(64) },
      }),
      database,
    );

    expect(response).toEqual({
      id: 'synthetic-owner-user-id',
      organization_id: 'synthetic-organization-id',
      role: 'owner',
      is_active: true,
      client_id: null,
    });
    const profileQuery = queries.find((sql) => sql.includes('FROM profiles'));
    expect(profileQuery).toContain('NULL AS client_id');
    expect(profileQuery).not.toContain('client_id FROM profiles');
  });
});
