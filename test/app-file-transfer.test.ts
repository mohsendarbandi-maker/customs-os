import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

describe('cross-workspace file handoff', () => {
  it('stores file bytes in IndexedDB and consumes a transfer only for its intended destination', () => {
    const transfer = read('src/lib/appFileTransfer.ts');
    expect(transfer).toContain("indexedDB.open(DATABASE_NAME");
    expect(transfer).toContain("createObjectStore(STORE_NAME, { keyPath: 'id' })");
    expect(transfer).toContain('file.slice(0, file.size');
    expect(transfer).toContain('value.target !== expectedTarget');
    expect(transfer).toContain('store.delete(id)');
    expect(transfer).toContain('TRANSFER_TTL_MS');
    expect(transfer).toContain('export async function consumeAppFileTransferWithContext');
    expect(transfer).toContain('export async function consumeAppFileTransfer(');
  });

  it('keeps PDF Studio and File Manager handoff active while Chat supports text-only D1 messaging', () => {
    const chat = read('src/features/chat/ChatPage.tsx');
    const studio = read('src/pages/PdfStudioPage.tsx');
    const manager = read('src/pages/FileManagerPage.tsx');

    expect(chat).toContain('sendChatTextMessage');
    expect(chat).toContain('CHAT_POLL_INTERVAL_MS');
    expect(chat).not.toContain('CloudflareTransferNotice');
    expect(chat).not.toContain('type="file"');
    expect(studio).toContain("consumeAppFileTransfer(incomingTransferId, 'pdf-studio')");
    expect(studio).toContain("transferReadyOutput(output, 'file-manager')");
    expect(manager).toContain("consumeAppFileTransfer(incomingTransferId, 'file-manager')");
    expect(manager).toContain("transferFileFromManager(file,'pdf-studio')");
    expect(manager).toContain('uploadCloudflareFileManagerFile');
  });

  it('does not expose a false chat-forward action in the text-only Cloudflare chat', () => {
    const chat = read('src/features/chat/ChatPage.tsx');
    const api = read('src/features/chat/api.ts');
    expect(chat).toContain('sendChatTextMessage');
    expect(chat).not.toContain('forwardChatMessage');
    expect(api).toContain('/api/chat/conversations');
    expect(api).not.toContain('supabase');
    expect(api).not.toContain('forwardChatMessage');
  });
});
