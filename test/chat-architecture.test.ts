import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read=(path:string)=>readFileSync(resolve(process.cwd(),path),'utf8');

describe('chat architecture invariants',()=>{
  it('keeps one canonical settings implementation',()=>{
    const legacy=read('src/pages/SettingsPage.tsx');
    expect(legacy).toContain("export { SettingsEnterprisePage as SettingsPage }");
    expect(legacy).not.toContain("localStorage.setItem('customs-settings'");
  });

  it('enables authenticated D1 direct messages with a text-only interface',()=>{
    const page=read('src/features/chat/ChatPage.tsx');
    const api=read('src/features/chat/api.ts');
    expect(page).toContain('sendChatTextMessage');
    expect(page).toContain('getChatConversations');
    expect(page).toContain('CHAT_POLL_INTERVAL_MS');
    expect(page).not.toContain('CloudflareTransferNotice');
    expect(api).toContain('/api/chat/users');
    expect(api).toContain('/api/chat/conversations');
    expect(api).not.toContain('supabase');
  });

  it('uses five-second polling instead of realtime listeners',()=>{
    const page=read('src/features/chat/ChatPage.tsx');
    const api=read('src/features/chat/api.ts');
    expect(page).toContain('window.setInterval');
    expect(page).toContain('conversationRefreshInFlight');
    expect(api).toContain('CHAT_POLL_INTERVAL_MS = 5000');
    expect(page).not.toContain('channel(');
  });

  it("excludes a user's own messages from the unread counter",()=>{
    const migration=read('supabase/migrations/20261018201149_fix_chat_unread_count_own_messages.sql');
    expect(migration).toContain('and (m.sender_id is null or m.sender_id <> auth.uid())');
    expect(migration).toContain('public.chat_user_is_member(p_conversation_id)');
    expect(migration).toContain('SET search_path TO');
  });

  it('keeps reminder creation simple and links optional shipment context through the D1 API',()=>{
    const page=read('src/features/reminders/RemindersPage.tsx');
    const linked=read('src/features/reminders/AddReminderButton.tsx');
    const api=read('worker/reminders-api.ts');
    expect(page).toContain('cloudflareRemindersApi.create');
    expect(page).toContain('quickShipmentSearch');
    expect(page).toContain("entityType:quickShipment?'shipments':null");
    expect(linked).toContain('entityType');
    expect(linked).toContain('entityId');
    expect(api).toContain("if (type === 'shipments')");
    expect(api).toContain('SELECT id,case_id FROM shipments WHERE id=? AND organization_id=? LIMIT 1');
  });

  it('registers kotaj through the authenticated D1 API and links File Manager documents',()=>{
    const page=read('src/pages/DeclarationRegistrationPage.tsx');
    const api=read('src/lib/cloudflareCustomsDeclarations.ts');
    expect(page).not.toMatch(/supabase|@supabase/i);
    expect(page).not.toContain('JalaliDateTimePicker');
    expect(page).toContain('cloudflareCustomsDeclarationsApi.create');
    expect(page).toContain('cloudflareCustomsDeclarationsApi.update');
    expect(page).toContain('FileManagerFilePicker');
    expect(api).toContain('/api/declarations');
    expect(api).toContain('KOTTAJ_NUMBER_ALREADY_EXISTS');
  });

  it('uses one shared conversation dataset for hierarchy rendering',()=>{
    const hierarchy=read('src/features/chat/ChatHierarchyPanel.tsx');
    expect(hierarchy).toContain('conversations:ChatConversation[]');
    expect(hierarchy).not.toContain("from'./api'");
    expect(hierarchy).not.toContain('listChatHierarchy(');
  });

  it('does not expose duplicate owner/group directory logic',()=>{
    const quickNav=read('src/features/chat/ChatQuickNav.tsx');
    expect(quickNav).toContain("export type ChatDirectoryMode = 'calls' | 'members';");
    expect(quickNav).not.toContain("mode==='groups'");
    expect(quickNav).not.toContain("mode==='owners'");
  });

  it('keeps chat preferences visibly gated instead of persisting an incomplete settings form',()=>{
    const settings=read('src/features/chat/ChatSettingsPanel.tsx');
    expect(settings).toContain('تنظیمات چت در حال انتقال به Cloudflare است.');
    expect(settings).not.toContain('localStorage.setItem');
    expect(settings).not.toContain('supabase');
  });

  it('keeps the shared offline queue worker singleton',()=>{
    const queue=read('src/lib/supabase.ts');
    const status=read('src/components/OfflineQueueStatus.tsx');
    expect(queue).toContain('startOfflineQueue()');
    expect(status).not.toContain('startOfflineQueue()');
  }); 
  it('bridges external messengers into the canonical chat instead of a second inbox',()=>{
    const migration=read('supabase/migrations/20261011164146_messenger_unified_chat_bridge.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    const integration=read('src/pages/MessengerIntegrationsPage.tsx');
    expect(migration).toContain('messenger_chats');
    expect(migration).toContain('conversation_id uuid references public.chat_conversations');
    expect(migration).toContain('external_message_id');
    expect(gateway).toContain('external_sender_name');
    expect(gateway).toContain('CORE_CHAT_MIRROR_FAILED');
    expect(integration).toContain('/api/messenger/connections');
    expect(integration).toContain('اتصال چت تلگرام و بله');
    expect(integration).not.toContain('conversationId:conversationId||null');
  });

  it('requires routed messenger destinations to link to a canonical conversation',()=>{
    const migration=read('supabase/migrations/20261018203000_messenger_routed_destination_requires_conversation.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    const integration=read('src/pages/MessengerIntegrationsPage.tsx');
    expect(migration).toContain("purpose not in ('inbox','shipment_notifications','shipment')");
    expect(migration).toContain('conversation_id is not null');
    expect(gateway).toContain('["inbox","shipment_notifications","shipment"].includes(purpose)');
    expect(integration).toContain('/api/messenger/chats');
    expect(integration).toContain('مرحله فعلی فقط پیام متنی تلگرام و بله است.');
  });

  it('makes chat attachments immediately available without scan gates',()=>{
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    const scanner=read('supabase/functions/scan-chat-file/index.ts');
    const chatApi=read('src/features/chat/api.ts');
    const chatPage=read('src/features/chat/ChatPage.tsx');
    expect(gateway).toContain('const attachment=(attachments||[]).find((a:any)=>Boolean(a.storage_path))');
    expect(gateway).not.toContain('security_status==="clean"');
    expect(gateway).not.toContain('ATTACHMENT_BLOCKED_BY_SECURITY_SCAN');
    expect(gateway).not.toContain('ATTACHMENT_NOT_CLEAN_OR_NOT_READY');
    expect(gateway).not.toContain('quarantine/');
    expect(scanner).toContain('enabled:false');
    expect(scanner).not.toContain('security_status:"clean"');
    expect(scanner).not.toContain('from("chat-files").move(quarantinePath,finalPath)');
    expect(chatApi).not.toContain("attachment.security_status !== 'clean'");
    expect(chatPage).not.toContain("a.security_status==='blocked'");
    expect(chatPage).not.toContain('فایل مسدود شد.');
  });

  it('uses a durable retry queue for internal-to-external text and file delivery',()=>{
    const migration=read('supabase/migrations/20261011164146_messenger_unified_chat_bridge.sql');
    const scheduler=read('supabase/migrations/20261011164554_messenger_outbox_scheduler.sql');
    const mediaMigration=read('supabase/migrations/20261011165430_messenger_media_delivery.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    expect(migration).toContain('messenger_delivery_outbox');
    expect(migration).toContain('for update skip locked');
    expect(scheduler).toContain('messenger-delivery-outbox-every-minute');
    expect(mediaMigration).toContain("('text','file','voice')");
    expect(gateway).toContain('messenger_claim_delivery_outbox');
    expect(gateway).toContain('FILE_TOO_LARGE_FOR_DESTINATION');
  });

  it('sends one real daily report per Tehran-local date and skips duplicates',()=>{
    const migration=read('supabase/migrations/20261011170619_messenger_daily_reports_and_dual_role.sql');
    const retryMigration=read('supabase/migrations/20261011171230_messenger_daily_report_retry_cap.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    expect(migration).toContain('messenger_report_snapshot');
    expect(migration).toContain('unique (messenger_chat_id, report_date)');
    expect(migration).toContain("p_timezone text default 'Asia/Tehran'");
    expect(migration).toContain('messenger-daily-report-retry-every-15-minutes');
    expect(retryMigration).toContain('attempt_count < 8');
    expect(gateway).toContain('path==="/api/messenger/reports/daily"');
    expect(gateway).toContain('messenger_claim_daily_report');
    expect(gateway).toContain('payload_summary:{source:"daily_report"');
    expect(gateway).toContain('function formatDailyReport');
  });

  it('keeps existing daily-report destinations eligible for two-way linked chat delivery',()=>{
    const migration=read('supabase/migrations/20261011170619_messenger_daily_reports_and_dual_role.sql');
    expect(migration).toContain("mc.purpose in ('inbox','daily_report','shipment_notifications','shipment')");
    expect(migration).toMatch(/and\s+mc\.conversation_id\s*=\s*new\.conversation_id/i);
  });

  it('separates the daily report time from retry-only processing',()=>{
    const schedule=read('supabase/migrations/20261011171840_messenger_daily_report_schedule.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    expect(schedule).toContain("'0 15 * * *'");
    expect(schedule).toContain('"mode":"scheduled"');
    expect(schedule).toContain('"mode":"retry"');
    expect(schedule).toContain('messenger-daily-report-every-day-1830-tehran');
    expect(gateway).toContain('requestBody.mode==="retry"?"retry":"scheduled"');
    expect(gateway).toContain('previousStatus!=="failed"&&!staleSending');
  });

  it('keeps the D1 text chat independent from legacy attachment realtime events',()=>{
    const migration=read('supabase/migrations/20261011172209_chat_attachment_realtime_refresh.sql');
    const page=read('src/features/chat/ChatPage.tsx');
    expect(migration).toContain('trg_chat_attachment_realtime_update');
    expect(migration).toContain("'attachment:update'");
    expect(migration).toContain("security_status, security_checked_at, security_error");
    expect(page).toContain('CHAT_POLL_INTERVAL_MS');
    expect(page).toContain('getChatMessages');
    expect(page).not.toContain("event:'attachment:update'");
    expect(page).not.toContain('channel(');
  });

  it('focuses daily reports on shipment status, completed work, pending tasks and recorded changes',()=>{
    const snapshotMigration=read('supabase/migrations/20261024221001_improve_messenger_daily_report_content.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    expect(snapshotMigration).toContain("'shipment_statuses', v_shipment_statuses");
    expect(snapshotMigration).toContain("'completed_work', v_completed_work");
    expect(snapshotMigration).toContain("'pending_work', v_pending_work");
    expect(snapshotMigration).toContain("'pending_ship_passes', v_pending_ship_passes");
    expect(snapshotMigration).toContain("'recent_changes', v_recent_changes");
    expect(gateway).toContain('Array.isArray(snapshot.shipment_statuses)');
    expect(gateway).toContain('Array.isArray(snapshot.completed_work)');
    expect(gateway).toContain('Array.isArray(snapshot.pending_work)');
    expect(gateway).toContain('Array.isArray(snapshot.recent_changes)');
    expect(gateway).toContain('کارهای انجام‌شده');
    expect(gateway).toContain('کارهای باقیمانده و نیازمند پیگیری');
    expect(gateway).toContain('تغییرات ثبت‌شده');
    expect(gateway).toContain('const statusFa=(value:unknown)=>');
    expect(gateway).not.toContain('number(snapshot.overdue_invoices)');
    expect(gateway).not.toContain('number(snapshot.payments_received_total_irr)');
    expect(gateway).not.toContain('number(snapshot.payments_paid_total_irr)');
  });

  it('does not retry terminally ineligible messenger deliveries',()=>{
    const migration=read('supabase/migrations/20261014153000_messenger_outbox_terminal_skip.sql');
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    expect(migration).toContain("'skipped'::text");
    expect(migration).toContain("'MESSAGE_NOT_ELIGIBLE_FOR_EXTERNAL_DELIVERY'");
    expect(migration).toContain("'DESTINATION_NO_LONGER_LINKED'");
    expect(gateway).toContain('const terminal=code==="MESSAGE_NOT_ELIGIBLE_FOR_EXTERNAL_DELIVERY"||code==="DESTINATION_NO_LONGER_LINKED";');
    expect(gateway).toContain('status:terminal?"skipped":"failed"');
    expect(gateway).toContain('claimed:rows.length,sent,failed,skipped');
  });

  it('discovers Bale private chat IDs and explains that phone numbers are not chat IDs',()=>{
    const gateway=read('supabase/functions/messenger-gateway/index.ts');
    const page=read('src/pages/MessengerIntegrationsPage.tsx');
    expect(gateway).toContain('BALE_CHAT_DISCOVERY_SAVE_FAILED');
    expect(gateway).toContain('شناسهٔ گفت‌وگوی بله (Chat ID) شما:');
    expect(gateway).toContain('BALE_CHAT_ID_NOT_FOUND');
    expect(page).toContain('Chat ID');
    expect(page).not.toContain('شناسهٔ گفت‌وگو (Chat ID)');
    expect(page).not.toContain('شمارهٔ موبایل را وارد نکنید');
  });

});