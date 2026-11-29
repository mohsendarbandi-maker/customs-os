import { describe, expect, it, vi } from 'vitest';
import stagingWorker from './migration-staging';

const host = 'customs-os-migration-staging.mohsen-darbandi.workers.dev';
const sessionCookie = '__Host-customs_os_session=ab'.padEnd('__Host-customs_os_session='.length + 64, 'a');

interface DbOptions {
  hasCredential?: boolean;
  sessionUserId?: string;
  sessionExpiresAt?: string;
}

const makeDb = (options: DbOptions = {}) => {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const profile = {
    email: 'admin@darbandicommercial.ir',
    id: 'synthetic-owner-profile',
    organization_id: 'synthetic-organization',
    role: 'owner',
    client_id: null,
    full_name: 'Synthetic Test Owner',
    phone: null,
    is_active: 1,
  };

  const db = {
    statements,
    prepare(sql: string) {
      const statement: any = {
        sql,
        values: [],
        bind(...values: unknown[]) {
          this.values = values;
          return this;
        },
        async first<T = Record<string, unknown>>() {
          if (sql.includes('SELECT 1 FROM customs_admin_credentials')) {
            return options.hasCredential === false ? null : ({ 1: 1 } as T);
          }
          if (sql.includes('SELECT user_id, expires_at, session_id, revoked_at FROM customs_admin_sessions')) {
            return {
              user_id: options.sessionUserId ?? 'synthetic-owner-profile',
              expires_at: options.sessionExpiresAt ?? '2999-01-01T00:00:00.000Z',
              session_id: 'synthetic-session-id',
              revoked_at: null,
            } as T;
          }
          if (sql.includes('FROM customs_admin_credentials c JOIN profiles p')) {
            return options.hasCredential === false ? null : (profile as T);
          }
          return null;
        },
        async all<T = Record<string, unknown>>() {
          return { results: [] as T[] };
        },
        async run() {
          return { meta: { changes: 1 } };
        },
      };
      statements.push(statement);
      return statement;
    },
    async batch() {
      return [];
    },
  };
  return db;
};

const makeEnv = (database: ReturnType<typeof makeDb>, extra: Record<string, unknown> = {}) => ({
  MIGRATION_DB: database,
  MIGRATION_ENVIRONMENT: 'staging',
  PRODUCTION_DATA_IMPORTED: 'false',
  ...extra,
} as never);

describe('staging health auth configuration', () => {
  it('reports only whether a D1 administrator credential row exists', async () => {
    const database = makeDb();
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/health'),
      makeEnv(database),
    );
    const body = await response.json() as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain('verifier');
    expect(database.statements.some((statement) => statement.sql.includes('CUSTOMS_ADMIN_PASSWORD'))).toBe(false);
  });

  it('reports that authentication is not configured when the D1 credential table is empty', async () => {
    const database = makeDb({ hasCredential: false });
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/health'),
      makeEnv(database),
    );
    const body = await response.json() as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.authenticationConfigured).toBe(false);
  });

  it('rejects a session whose user has no linked active D1 administrator credential', async () => {
    const database = makeDb({ hasCredential: false, sessionUserId: 'synthetic-unlinked-user' });
    const response = await stagingWorker.fetch(
      new Request('https://' + host + '/api/reminders', {
        headers: {
          cookie: sessionCookie,
          origin: 'https://' + host,
        },
      }),
      makeEnv(database),
    );

    expect(response.status).toBe(401);
    expect(database.statements.some((statement) => statement.sql.includes('operational_reminders'))).toBe(false);
  });
});

describe('Cloudflare Worker Gemini API', () => {
  const request = (body: Record<string, unknown>, origin = 'https://' + host) =>
    new Request('https://' + host + '/api/ai', {
      method: 'POST',
      headers: {
        origin,
        cookie: sessionCookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  it('requires an active D1-linked administrator session before calling Gemini', async () => {
    const providerFetch = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'پاسخ آزمایشی ارائه‌دهنده' }] } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', providerFetch);
    try {
      const response = await stagingWorker.fetch(request({ query: 'سلام' }), makeEnv(makeDb(), {
        GEMINI_API_KEY: 'synthetic-gemini-api-key',
      }));
      const body = await response.json() as Record<string, unknown>;
      expect(response.status).toBe(200);
      expect(body.answer).toBe('پاسخ آزمایشی ارائه‌دهنده');
      expect(body.context_loaded).toBe(false);
      expect(body.persisted).toBe(false);
      expect(providerFetch).toHaveBeenCalledTimes(1);

      providerFetch.mockClear();
      const missingCredential = makeDb({ hasCredential: false });
      const unauthorized = await stagingWorker.fetch(
        request({ query: 'سلام' }),
        makeEnv(missingCredential, { GEMINI_API_KEY: 'synthetic-gemini-api-key' }),
      );
      expect(unauthorized.status).toBe(401);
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
      }), makeEnv(makeDb(), { GEMINI_API_KEY: 'synthetic-gemini-api-key' }));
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
      const env = makeEnv(makeDb(), { GEMINI_API_KEY: 'synthetic-gemini-api-key' });
      const empty = await stagingWorker.fetch(request({ extraction: true }), env);
      expect(empty.status).toBe(422);

      const unsupported = await stagingWorker.fetch(request({
        extraction: true,
        document_mime_type: 'application/x-msdownload',
        document_data: 'AAAA',
      }), env);
      expect(unsupported.status).toBe(415);

      const badSchema = await stagingWorker.fetch(request({
        extraction: true,
        document_mime_type: 'application/pdf',
        document_data: 'JVBERi0xLjQ=',
        formSchema: [{ key: 'bad key', label: 'فیلد نامعتبر' }],
      }), env);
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
      const response = await stagingWorker.fetch(
        request({ query: 'سلام' }, 'https://attacker.example'),
        makeEnv(makeDb(), { GEMINI_API_KEY: 'synthetic-gemini-api-key' }),
      );
      expect(response.status).toBe(403);
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
