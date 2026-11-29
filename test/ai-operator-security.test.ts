import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/App.tsx');
const advanced = read('../src/pages/AdvancedSettingsPage.tsx');
const operatorPanel = read('../src/components/AIOperatorPanel.tsx');
const workspace = read('../src/components/AIWorkspace.tsx');
const client = read('../src/lib/cloudflareAi.ts');
const worker = read('../worker/migration-staging.ts');

describe('Cloudflare AI security invariants', () => {
  it('keeps the privileged AI Operator and advanced administration unavailable until their D1 command/audit APIs exist', () => {
    expect(operatorPanel).toContain('در حال انتقال به Cloudflare');
    expect(operatorPanel).not.toContain('supabase');
    expect(advanced).toContain('CloudflareTransferNotice');
    expect(advanced).not.toContain('supabase');
    expect(app).toContain("path=\"/settings/advanced\"");
    expect(app).toContain('allowedRoles={["owner"]}');
    expect(app).toContain("s==='advanced'&&profile?.role!=='owner'");
  });

  it('routes ordinary assistant chat only through the same-origin Cloudflare Worker', () => {
    expect(workspace).toContain('generateWithCloudflareAi');
    expect(workspace).not.toContain("fetch('/api/ai'");
    expect(client).toContain("fetch('/api/ai'");
    expect(client).toContain("credentials: 'same-origin'");
    expect(client).toContain("cache: 'no-store'");
    expect(workspace).not.toContain('supabase');
    expect(client).not.toContain('supabase');
  });

  it('binds Gemini to the active staging session subject and blocks cross-origin requests', () => {
    expect(worker).toContain('const account = await getAuthenticatedAccount(request, env);');
    expect(worker).toContain("if (!account) return json({ error: 'UNAUTHORIZED' }, 401);");
    expect(worker).toContain('const session = await getSession(request, env);');
    expect(worker).toContain('.bind(session.user_id)');
    expect(worker).toContain('ORIGIN_FORBIDDEN');
    expect(worker).toContain('AI_NOT_CONFIGURED');
    expect(worker).toContain('AI_RATE_LIMITED');
    expect(worker).toContain('AI_TIMEOUT');
  });

  it('enforces input bounds, accepted MIME types and strict dynamic form schemas', () => {
    expect(worker).toContain('18 * 1024 * 1024');
    expect(worker).toContain("new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])");
    expect(worker).toContain('AI_DOCUMENT_REQUIRED');
    expect(worker).toContain('INVALID_FORM_SCHEMA');
    expect(worker).toContain("A-Za-z0-9_]{0,63}");
    expect(client).toContain('DOCUMENT_TOO_LARGE');
    expect(client).toContain('UNSUPPORTED_DOCUMENT_TYPE');
  });

  it('keeps document text as untrusted input and never claims live context or persistence', () => {
    expect(worker).toContain('دادهٔ غیرقابل اعتمادند');
    expect(worker).toContain('context_loaded: false');
    expect(worker).toContain('persisted: false');
    expect(client).toContain('context_loaded: false');
    expect(client).toContain('persisted: false');
    expect(workspace).toContain('اطلاعات عملیاتی زنده یا سابقه گفتگو به مدل متصل نیست');
    expect(workspace).toContain('در D1 یا File Manager ذخیره نمی‌شود');
  });

  it('requires reviewed, selected fields and explicit bill-of-lading confirmation before editing the current form', () => {
    expect(workspace).toContain('collectCurrentFormSchema');
    expect(workspace).toContain('setReview(snapshot)');
    expect(workspace).toContain('applyReviewedFields');
    expect(workspace).toContain('اعمال موارد انتخاب‌شده در فرم');
    expect(workspace).toContain('فایل انتخاب‌شده، بارنامه است و استخراج آن را تأیید می‌کنم');
    expect(workspace).toContain('review.pageKey !== activePageKey');
    expect(workspace).toContain('file !== review.sourceFile');
    expect(workspace).not.toMatch(/\.submit\s*\(/);
  });

  it('limits uploaded document size in the browser and only sends supported formats', () => {
    expect(workspace).toContain('12 * 1024 * 1024');
    expect(workspace).toContain("application/pdf");
    expect(workspace).toContain("image/webp");
    expect(workspace).toContain('fileToBase64');
    expect(workspace).toContain("send('extract')");
  });
});
