import { describe, expect, it } from 'vitest';
import stagingWorker, { calculateImportSnapshotParity } from './migration-staging';

describe('migration snapshot row-count parity', () => {
  it('does not treat valid D1 records created after import verification as missing source rows', () => {
    expect(calculateImportSnapshotParity(19, 1, 0)).toEqual({
      snapshotRows: 18,
      parityRows: 18,
    });
  });

  it('still detects a missing imported row after excluding post-snapshot additions', () => {
    expect(calculateImportSnapshotParity(18, 1, 0)).toEqual({
      snapshotRows: 17,
      parityRows: 17,
    });
  });

  it('excludes separately verified reference rows from the imported snapshot count', () => {
    expect(calculateImportSnapshotParity(20, 1, 2)).toEqual({
      snapshotRows: 19,
      parityRows: 17,
    });
  });
});

const health = async (password?: string) => {
  const response = await stagingWorker.fetch(
    new Request('https://customs-os-migration-staging.mohsen-darbandi.workers.dev/health'),
    {
      MIGRATION_ENVIRONMENT: 'staging',
      PRODUCTION_DATA_IMPORTED: 'false',
      CUSTOMS_ADMIN_PASSWORD: password,
    } as never,
  );
  return { response, body: await response.json() as Record<string, unknown> };
};

describe('staging native-auth session boundary', () => {
  it('disables every legacy admin session after native credentials have been enrolled', async () => {
    let legacySessionLookup = false;
    const db = {
      prepare(sql: string) {
        const statement = {
          bind() { return statement; },
          async first<T>() {
            if (sql.includes('FROM customs_os_auth_credentials')) {
              return { user_id: 'existing-admin-profile' } as T;
            }
            if (sql.includes('FROM customs_admin_sessions')) {
              legacySessionLookup = true;
              return {
                user_id: 'owner-cloudflare-staging',
                expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                session_id: 'legacy-session-id',
                revoked_at: null,
              } as T;
            }
            throw new Error('Unexpected D1 query in legacy-session boundary test: ' + sql);
          },
          async all<T>() { return { results: [] as T[] }; },
          async run() { return { meta: { changes: 0 } }; },
        };
        return statement;
      },
      async batch() { return []; },
    };

    const response = await stagingWorker.fetch(
      new Request(
        'https://customs-os-migration-staging.mohsen-darbandi.workers.dev/api/cases',
        { headers: { cookie: 'customs_os_stage_session=legacy-token' } },
      ),
      {
        MIGRATION_DB: db,
        MIGRATION_ENVIRONMENT: 'staging',
        PRODUCTION_DATA_IMPORTED: 'false',
      } as never,
    );

    expect(response.status).toBe(401);
    expect(legacySessionLookup).toBe(false);
  });

  it('does not fall back to a legacy admin cookie when a native D1 cookie is present but invalid or password-reset-gated', async () => {
    let legacySessionLookup = false;
    const db = {
      prepare(sql: string) {
        const statement = {
          bind() { return statement; },
          async first<T>() {
            if (sql.includes('FROM customs_os_auth_sessions')) return null as T | null;
            if (sql.includes('FROM customs_admin_sessions')) {
              legacySessionLookup = true;
              return {
                user_id: 'owner-cloudflare-staging',
                expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
                session_id: 'legacy-session-id',
                revoked_at: null,
              } as T;
            }
            throw new Error('Unexpected D1 query in auth boundary test: ' + sql);
          },
          async all<T>() { return { results: [] as T[] }; },
          async run() { return { meta: { changes: 0 } }; },
        };
        return statement;
      },
      async batch() { return []; },
    };

    const nativeToken = 'a'.repeat(64);
    const response = await stagingWorker.fetch(
      new Request(
        'https://customs-os-migration-staging.mohsen-darbandi.workers.dev/api/cases',
        {
          headers: {
            cookie: 'customs_os_session=' + nativeToken + '; customs_os_stage_session=legacy-token',
          },
        },
      ),
      {
        MIGRATION_DB: db,
        MIGRATION_ENVIRONMENT: 'staging',
        PRODUCTION_DATA_IMPORTED: 'false',
      } as never,
    );

    expect(response.status).toBe(401);
    expect(legacySessionLookup).toBe(false);
  });
});

describe('staging health auth configuration', () => {
  it('reports only whether the admin secret exists', async () => {
    const { response, body } = await health('test-only-secret');
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain('test-only-secret');
  });

  it('reports an absent admin secret without changing health status', async () => {
    const { response, body } = await health();
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(false);
  });
});
