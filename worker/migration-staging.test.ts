import { describe, expect, it } from 'vitest';
import stagingWorker from './migration-staging';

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

describe('staging health auth configuration', () => {
  it('reports only whether the admin secret exists', async () => {
    const { response, body } = await health('test-only-secret');
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain('test-only-secret');
  });


  it('rejects a valid session issued to a different subject before entering the owner-scoped reminders API', async () => {
    const statements: string[] = [];
    const db = {
      prepare(sql: string) {
        statements.push(sql);
        return {
          bind() {
            return {
              async first<T = Record<string, unknown>>() {
                return {
                  user_id: 'different-user',
                  expires_at: '2999-01-01T00:00:00.000Z',
                  session_id: 'session-for-different-user',
                  revoked_at: null,
                } as T;
              },
              async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
              async run() { return { meta: { changes: 0 } }; },
            };
          },
        };
      },
      async batch() { return []; },
    };
    const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
    const response = await stagingWorker.fetch(new Request(
      'https://' + host + '/api/reminders',
      {
        method: 'GET',
        headers: {
          cookie: 'customs_os_stage_session=valid-token-for-other-user',
          origin: 'https://' + host,
        },
      },
    ), {
      MIGRATION_DB: db,
      MIGRATION_ENVIRONMENT: 'staging',
      PRODUCTION_DATA_IMPORTED: 'false',
    } as never);

    expect(response.status).toBe(401);
    expect(statements.some((sql) => sql.includes('operational_reminders'))).toBe(false);
  });

  it('reports an absent admin secret without changing health status', async () => {
    const { response, body } = await health();
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(false);
  });
});
