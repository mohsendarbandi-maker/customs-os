import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  archiveCloudflareFileManagerFile, downloadCloudflareFileManagerFile,
  listCloudflareFileManagerFiles, listCloudflareFileManagerFolders,
  restoreCloudflareFileManagerFile, searchCloudflareFileManager,
} from './cloudflareFileManager';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare File Manager frontend adapter', () => {
  it('lists folders and files with same-origin D1 credentials', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, folders: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, items: [], total: 0, limit: 100, offset: 0 }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await listCloudflareFileManagerFolders();
    await listCloudflareFileManagerFiles('folder-1');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/file-manager/folders');
    expect(fetchMock.mock.calls[1][0]).toContain('/api/file-manager/files?folder_id=folder-1');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
    expect(fetchMock.mock.calls[0][1].cache).toBe('no-store');
  });

  it('searches and archives through the Worker API', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, items: [], total: 0 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, archived: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, restored: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await searchCloudflareFileManager('بارنامه');
    await archiveCloudflareFileManagerFile('file-1');
    await restoreCloudflareFileManagerFile('file-1');
    expect(fetchMock.mock.calls[0][0]).toContain('/api/file-manager/search?q=');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/file-manager/files/file-1/archive');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/file-manager/files/file-1/restore');
  });

  it('downloads the archived binary from the same-origin Worker', async () => {
    const blob = new Blob(['document bytes'], { type: 'application/pdf' });
    const fetchMock = vi.fn().mockResolvedValue(new Response(blob, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await downloadCloudflareFileManagerFile('asset-1');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/files/asset-1/download');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
    expect(await result.text()).toBe('document bytes');
  });

  it('maps unknown Worker error codes to a safe Persian message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      ok: false, error: 'INTERNAL_DATABASE_DETAIL',
    }), { status: 500 })));
    await expect(listCloudflareFileManagerFolders()).rejects.toMatchObject({
      message: 'عملیات فایل‌منیجر انجام نشد. لطفاً بعداً دوباره تلاش کنید.',
    });
  });
});
