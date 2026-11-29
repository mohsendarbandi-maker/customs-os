import { describe, expect, it, vi } from 'vitest';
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


describe('Cloudflare Worker Gemini API', () => {
  const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
  const makeDb = (userId = 'owner-cloudflare-staging') => ({
    prepare(sql: string) {
      return {
        bind(..._values: unknown[]) {
          return {
            async first<T = Record<string, unknown>>() {
              if (sql.includes('customs_admin_sessions')) {
                return {
                  user_id: userId,
                  expires_at: '2999-01-01T00:00:00.000Z',
                  session_id: 'session-a',
                  revoked_at: null,
                } as T;
              }
              return null;
            },
            async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
            async run() { return { meta: { changes: 0 } }; },
          };
        },
      };
    },
    async batch() { return []; },
  });

  const env = (userId = 'owner-cloudflare-staging') => ({
    MIGRATION_DB: makeDb(userId),
    MIGRATION_ENVIRONMENT: 'staging',
    PRODUCTION_DATA_IMPORTED: 'false',
    GEMINI_API_KEY: 'test-gemini-key',
  } as never);

  const request = (body: Record<string, unknown>, origin = 'https://' + host) =>
    new Request('https://' + host + '/api/ai', {
      method: 'POST',
      headers: {
        origin,
        cookie: 'customs_os_stage_session=valid-session-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  it('requires a valid same-origin session that matches the staging profile before calling Gemini', async () => {
    const providerFetch = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'پاسخ آزمایشی ارائه‌دهنده' }] } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', providerFetch);
    try {
      const response = await stagingWorker.fetch(request({ query: 'سلام' }), env());
      const body = await response.json() as Record<string, unknown>;
      expect(response.status).toBe(200);
      expect(body.answer).toBe('پاسخ آزمایشی ارائه‌دهنده');
      expect(body.context_loaded).toBe(false);
      expect(body.persisted).toBe(false);
      expect(providerFetch).toHaveBeenCalledTimes(1);

      providerFetch.mockClear();
      const wrongSubject = await stagingWorker.fetch(request({ query: 'سلام' }), env('different-user'));
      expect(wrongSubject.status).toBe(401);
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends a validated document schema to Gemini without persisting the document or extracted values', async () => {
    let providerBody: Record<string, unknown> | null = null;
    const providerFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      providerBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ billOfLading: 'BL-12345' }) }] } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', providerFetch);
    try {
      const response = await stagingWorker.fetch(request({
        query: 'اطلاعات بارنامه را استخراج کن',
        extraction: true,
        document_mime_type: 'application/pdf',
        document_data: 'JVBERi0xLjQ=',
        formSchema: [{ key: 'billOfLading', label: 'شماره بارنامه' }],
      }), env());
      const body = await response.json() as Record<string, unknown>;
      expect(response.status).toBe(200);
      expect(body.data).toEqual({ billOfLading: 'BL-12345' });
      expect(body.persisted).toBe(false);
      expect(providerBody).not.toBeNull();
      const generationConfig = providerBody?.generationConfig as Record<string, unknown>;
      expect(generationConfig.responseMimeType).toBe('application/json');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects empty extraction, unsupported types and unsafe schemas before calling Gemini', async () => {
    const providerFetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', providerFetch);
    try {
      const empty = await stagingWorker.fetch(request({ extraction: true }), env());
      expect(empty.status).toBe(422);

      const unsupported = await stagingWorker.fetch(request({
        extraction: true,
        document_mime_type: 'application/x-msdownload',
        document_data: 'AAAA',
      }), env());
      expect(unsupported.status).toBe(415);

      const badSchema = await stagingWorker.fetch(request({
        extraction: true,
        document_mime_type: 'application/pdf',
        document_data: 'JVBERi0xLjQ=',
        formSchema: [{ key: 'bad key', label: 'فیلد نامعتبر' }],
      }), env());
      expect(badSchema.status).toBe(422);
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects cross-origin calls before contacting Gemini', async () => {
    const providerFetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', providerFetch);
    try {
      const response = await stagingWorker.fetch(request({ query: 'سلام' }, 'https://attacker.example'), env());
      expect(response.status).toBe(403);
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
