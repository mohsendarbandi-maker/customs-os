# Messenger inbox in Chat V2 — implementation record

Date: 2026-12-06
Branch: `fix/d1-operational-data-integration`
Related PR: #340

## User request

Show the already-connected Telegram and Bale inboxes inside the main Customs OS chat, with incoming messages, conversation/contact list, message history available from the bot connection, and the ability to reply from the website.

## Verified architecture

- The active website Chat UI uses the Cloudflare D1 `chat_v2_*` API (`worker/chat-api-v2.ts`).
- The active Telegram/Bale connection records and webhook credentials are currently in Supabase (`messenger_connections`, credentials referenced through Vault).
- The current Worker forwards `/api/messenger/*` and `/webhooks/messenger/*` to the Supabase Edge Function `messenger-gateway`.
- The Supabase migrations `20261011164146_messenger_unified_chat_bridge.sql` and `20261011165706_messenger_inbound_chat_bridge.sql` bridge messages into the legacy Supabase `chat_messages` / `chat_conversations` model, not the current D1 `chat_v2_messages` / `chat_v2_conversations` model.
- The separate `worker/messenger-api.ts` is a D1-native prototype, but it is not wired into `worker/index.ts`; the active route is the Supabase Edge Function proxy. Its schema and credentials are not the same as the live Supabase messenger connections.
- Therefore the current bridge cannot make messages appear in Chat V2 merely by adding a tab or changing the chat list query.

## Safe implementation target

1. Preserve existing Supabase messenger connections, Vault secrets, webhook URLs, file archive routes, and daily-report destinations.
2. Add a server-to-server authenticated bridge from the Supabase webhook/outbox service to the D1 Worker. Do not expose bot tokens, Vault references, service-role credentials, or webhook secrets to the browser.
3. Add organization-scoped D1 records/mappings for external conversations and idempotent external message IDs.
4. On inbound Telegram/Bale updates, upsert an external conversation and persist the message in Chat V2 with `external_platform`, `external_connection_id`, `external_chat_id`, `external_message_id`, `external_sender_id`, and `external_sender_name`.
5. On a Chat V2 reply, enqueue delivery to the mapped messenger destination and let the existing server-side gateway send it. Record retryable delivery state and the provider message ID.
6. Render external conversations in the main Chat UI with platform/source labels and preserve the existing internal chat list and behavior.
7. Keep file-archive and daily-report destinations out of the ordinary inbox unless explicitly configured as inbox conversations.
8. Add tests for webhook replay/idempotency, organization isolation, unauthorized bridge calls, inbound rendering, outbound retry, and provider errors.

## Important platform limitation

Telegram Bot API and Bale Bot API expose chats/messages delivered to the bot and permitted by the provider. They do not provide the bot with a user's complete personal contact list or arbitrary private-account history from before the bot interaction. The website can show discovered bot conversations and their available message history, and can send replies through the bot. It must not claim to be a full personal-account client.

## Configuration / release gate

The server-to-server bridge requires a dedicated high-entropy secret configured independently in Cloudflare Worker secrets and Supabase Edge Function secrets (or an equivalent verified signing scheme). The current connector toolset does not expose a safe secret-write operation in this task, and no secret should be hard-coded or committed. The bridge code must remain disabled until both sides are configured.

No production data, existing messenger credentials, webhook registration, database records, or production deployment were changed as part of this investigation.
