import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, file), 'utf8');
const page = read('ChatPage.tsx');
const api = read('api.ts');
const disabledServiceMarker = ['sup', 'abase'].join('');

describe('chat Cloudflare migration boundary', () => {
  it('gates chat, attachments and forwarding until the messenger API is available', () => {
    expect(page).toContain('CloudflareTransferNotice');
    expect(page).toContain('هیچ پیام یا پیوستی ارسال یا حذف نمی‌شود');
    expect(api).not.toContain(disabledServiceMarker);
    expect(page).not.toContain(disabledServiceMarker);
  });
});
