import { describe, expect, it } from 'vitest';
import {
  handleChatV2Api,
  type ChatV2Database,
  type ChatV2Statement,
  type ChatV2Profile,
} from './chat-api-v2';

class FakeStatement implements ChatV2Statement {
  private values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeDatabase) {}
  values: unknown[] = [];
  bind(...values: unknown[]): ChatV2Statement { this.values = values; return this; }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return this.db.first<T>(this.sql, this.values);
  }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    return this.db.all<T>(this.sql, this.values);
  }
  async run(): Promise<{ meta?: { changes?: number } }> {
    return { meta: { changes: this.db.run(this.sql, this.values) } };
  }
}

class FakeDatabase implements ChatV2Database {
  prepare(sql: string): ChatV2Statement { return new FakeStatement(sql, this); }
  async batch(statements: ChatV2Statement[]): Promise<unknown[]> {
    for (const statement of statements as FakeStatement[]) this.run(statement.sql, statement.values);
    return [];
  }
  first<T>(sql: string): T | null {
    if (sql.includes('SELECT id FROM chat_v2_conversations LIMIT 1')) return null;
    throw new Error('Unexpected first query: ' + sql);
  }
  all<T>(): { results: T[] } { return { results: [] }; }
  run(_sql?: string, _values: unknown[] = []): number { return 1; }
}

const profile: ChatV2Profile = {
  id: 'user-1',
  organization_id: 'org-1',
  role: 'owner',
  is_active: true,
  client_id: null,
};

const makeRequest = (path: string, init: RequestInit = {}) => new Request(
  'https://darbandicommercial.ir' + path,
  { ...init, headers: { origin: 'https://darbandicommercial.ir', ...(init.headers || {}) } },
);

describe('Cloudflare D1 chat API v2', () => {
  it('exposes a health check after schema installation', async () => {
    const response = await handleChatV2Api(
      makeRequest('/api/chat/v2/health'),
      new FakeDatabase(),
      new URL('https://darbandicommercial.ir/api/chat/v2/health'),
      profile,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      api: 'chat-v2',
      database: 'd1',
      media_archive: 'not_configured',
    });
  });

  it('rejects cross-origin calls before touching D1', async () => {
    const database = new FakeDatabase();
    const response = await handleChatV2Api(
      new Request('https://darbandicommercial.ir/api/chat/v2/health', {
        headers: { origin: 'https://attacker.example' },
      }),
      database,
      new URL('https://darbandicommercial.ir/api/chat/v2/health'),
      profile,
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: 'ORIGIN_FORBIDDEN' });
  });

  it('rejects inactive and unsupported profiles', async () => {
    const response = await handleChatV2Api(
      makeRequest('/api/chat/v2/health'),
      new FakeDatabase(),
      new URL('https://darbandicommercial.ir/api/chat/v2/health'),
      { ...profile, role: 'unknown', is_active: false },
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: 'FORBIDDEN' });
  });

  it('does not expose unimplemented paths as successful responses', async () => {
    const response = await handleChatV2Api(
      makeRequest('/api/chat/v2/not-a-route'),
      new FakeDatabase(),
      new URL('https://darbandicommercial.ir/api/chat/v2/not-a-route'),
      profile,
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: 'NOT_FOUND' });
  });
});
