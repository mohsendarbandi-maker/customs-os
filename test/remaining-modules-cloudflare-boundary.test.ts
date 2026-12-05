import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(__dirname, '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const disabledServiceMarker = ['sup', 'abase'].join('');
const gatedPages = [
  'src/pages/DashboardPage.tsx','src/pages/MainMenuPage.tsx','src/pages/ControlCenterPage.tsx',
  'src/pages/AdvancedSettingsPage.tsx','src/pages/KnowledgeCenterPage.tsx',
  'src/pages/KnowledgeCenterV2Page.tsx','src/pages/OfficeAutomationPage.tsx','src/pages/CustomsOfficesPage.tsx',
  'src/pages/CaspianMaritimePage.tsx','src/pages/MaritimePage.tsx','src/pages/ShippingManagementPage.tsx',
  'src/pages/VesselSearchPage.tsx','src/pages/VesselMultiSourcePage.tsx','src/pages/VesselTrackingPage.tsx',
  'src/pages/ShareImportPage.tsx',
];
const gatedComponents = [
  'src/components/AIOperatorPanel.tsx','src/components/AIWorkspaceUploadQueue.tsx',
  'src/components/CloudSyncStatus.tsx','src/components/MaritimeDirectoryPanel.tsx','src/components/MaritimeTab.tsx',
  'src/components/OperationalAlertsDropdown.tsx','src/components/SessionLifecycle.tsx','src/components/SessionManagementPanel.tsx',
  'src/components/SettingsPersistenceBridge.tsx','src/components/QueryCachePersistence.tsx','src/features/chat/ChatPage.tsx',
  'src/features/chat/ChatQuickNav.tsx','src/features/chat/ChatSettingsPanel.tsx','src/features/chat/api.ts',
  'src/features/chat/push.ts','src/features/chat/voiceCall.ts','src/features/chat/VoiceCallPanel.tsx',
  'src/features/reminders/RemindersPage.tsx','src/features/reminders/RemindersHomeCard.tsx',
  'src/features/reminders/AddReminderButton.tsx','src/features/reminders/push.ts','src/features/reminders/reminderCore.ts',
  'src/lib/edgeFunction.ts','src/lib/ownerConsole.ts','src/lib/offlineQueue.ts',
];
describe('remaining modules Cloudflare migration boundary',()=>{
 it('gates pages without a complete D1 API behind the shared transfer notice',()=>{
  for(const page of gatedPages){const source=read(page);expect(source,page).toContain('CloudflareTransferNotice');expect(source,page).not.toContain(disabledServiceMarker);}
 });

  it('routes Telegram and Bale text messaging through the authenticated Cloudflare D1 gateway',()=>{
  const page=read('src/pages/MessengerIntegrationsPage.tsx');
  const worker=read('worker/messenger-api.ts');
  const entry=read('worker/staging-isolated.ts');
  expect(page).toContain('/api/messenger/connections');
  expect(page).toContain('/api/messenger/chats');
  expect(page).toContain('/api/messenger/messages');
  expect(page).toContain("'telegram'");
  expect(page).toContain("'bale'");
  expect(page).not.toContain(disabledServiceMarker);
  expect(worker).toContain('D1_BACKUP_ENCRYPTION_KEY');
  expect(worker).toContain('AES-GCM');
  expect(worker).toContain('HKDF');
  expect(worker).toContain('x-telegram-bot-api-secret-token');
  expect(worker).toContain('/webhooks/messenger/bale/');
  expect(entry).toContain('handleMessengerApi');
  expect(entry).toContain('handleMessengerWebhook');
  expect(entry).toContain("url.pathname.startsWith('/api/messenger/')");
 });
 it('routes the regular AI workspace through the authenticated Cloudflare Gemini Worker',()=>{
    const page=read('src/components/AIWorkspace.tsx');
    const client=read('src/lib/cloudflareAi.ts');
    const worker=read('worker/migration-staging.ts');
    expect(page).toContain('generateWithCloudflareAi');
    expect(page).toContain('collectCurrentFormSchema');
    expect(page).toContain('applyReviewedFields');
    expect(page).toContain('فرم خودکار ثبت نمی‌شود.');
    expect(page).not.toContain(disabledServiceMarker);
    expect(client).toContain("fetch('/api/ai'");
    expect(client).toContain("credentials: 'same-origin'");
    expect(worker).toContain('const account = await getAuthenticatedAccount(request, env);');
    expect(worker).toContain('if (!account) return json({ error: \'UNAUTHORIZED\' }, 401);');
    expect(worker).toContain('persisted: false');
    expect(worker).not.toContain('supabase.co');
  });

 it('keeps local appearance preferences and D1 shipment status visible without old backend calls',()=>{
  const settings=read('src/pages/SettingsEnterprisePage.tsx');
  expect(settings).toContain('visual-theme-options');expect(settings).toContain('layout-preset-options');
  expect(settings).toContain('appearance.setLayoutPreset');expect(settings).toContain('در حال انتقال');expect(settings).not.toContain(disabledServiceMarker);
  const home=read('src/pages/DesktopHomePage.tsx');
  expect(home).toContain('<LatestShipmentStatuses/>');expect(home).toContain('نمای کلی سازمان');expect(home).toContain('کل محموله‌ها');
  expect(home).toContain('دریافت شاخص‌های سازمانی از Cloudflare ناموفق بود');expect(home).not.toContain(disabledServiceMarker);
 });
 it('removes direct legacy backend requests from inactive chat, reminders, AI and maritime components',()=>{
  for(const component of gatedComponents)expect(read(component),component).not.toContain(disabledServiceMarker);
 });
 it('keeps the local offline cache but refuses to replay unmigrated RPC operations',()=>{
  const queue=read('src/lib/offlineQueue.ts');expect(queue).toContain('saveOfflineQueryCache');
  expect(queue).toContain('readOfflineQueryCache');expect(queue).toContain('CLOUDFLARE_TRANSFER_IN_PROGRESS');
  expect(queue).not.toContain(disabledServiceMarker);
 });
 it('keeps the global auth provider mounted while disabling the unsupported device lifecycle listener',()=>{
  expect(read('src/App.tsx')).toContain('<SessionLifecycle/>');
  expect(read('src/components/SessionLifecycle.tsx')).toContain('return null');
  expect(read('src/pages/LoginPage.tsx')).toContain("'/api/auth/login'");
 });
});
