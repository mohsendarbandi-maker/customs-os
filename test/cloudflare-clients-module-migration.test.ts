import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Cloudflare clients module migration', () => {
  const page = read('src/pages/ClientRegistryPage.tsx');
  const api = read('src/lib/cloudflareClients.ts');
  const worker = read('worker/clients-api.ts');
  const clientDocumentsPage = read('src/pages/ClientDocumentManagerPage.tsx');

  it('keeps customer create, list, update and delete on the D1 Worker API', () => {
    expect(page).not.toContain('supabase');
    expect(page).toContain('cloudflareClientsApi.list');
    expect(page).toContain('cloudflareClientsApi.create');
    expect(page).toContain('cloudflareClientsApi.update');
    expect(page).toContain('cloudflareClientsApi.remove');
    expect(api).toContain("'/api/clients?'");
    expect(api).toContain("'/api/clients'");
    expect(api).toContain("method: 'PATCH'");
    expect(api).toContain("method: 'DELETE'");
    expect(worker).toContain('handleClientsApi');
    expect(worker).toContain('CLIENT_HAS_DEPENDENCIES');
  });

  it('keeps company documents disabled until the shared Cloudflare file manager API is ready', () => {
    expect(clientDocumentsPage).toContain('CloudflareTransferNotice');
    expect(clientDocumentsPage).not.toContain('supabase');
    expect(clientDocumentsPage).not.toContain('uploadTelegramArchivedFile');
    expect(clientDocumentsPage).not.toContain('supabase.storage');
  });

  it('uses Persian safe errors instead of showing backend error codes', () => {
    expect(api).toContain('عملیات انجام نشد. لطفاً بعداً دوباره تلاش کنید.');
    expect(api).not.toContain("'عملیات انجام نشد: ' + code");
    expect(page).toContain('safeClientError');
    expect(page).not.toContain('e?.message');
  });
});
