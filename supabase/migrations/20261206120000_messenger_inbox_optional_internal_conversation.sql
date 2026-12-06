-- Standalone Telegram/Bale inboxes may receive and reply to bot messages
-- without being attached to a legacy Supabase chat conversation.
-- Shipment notifications still require a canonical conversation.
begin;

alter table public.messenger_chats
  drop constraint if exists messenger_chat_conversation_required_for_routed_purposes;

alter table public.messenger_chats
  add constraint messenger_chat_conversation_required_for_routed_purposes
  check (
    purpose not in ('shipment_notifications','shipment')
    or conversation_id is not null
  );

commit;
