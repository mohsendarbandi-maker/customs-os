# Telegram and Bale inbox in the main Chat page

Date: 2026-12-06
Branch: `fix/d1-operational-data-integration`
Related PR: #340

## User request

Show the already-connected Telegram and Bale bot conversations from inside the website's main Chat page, with a contact/conversation list, available message history, and the ability to reply from the website.

## Verified existing architecture

- The main website chat uses Cloudflare D1 `chat_v2_*`.
- Messenger connection credentials remain in Supabase Vault and are accessed only by the existing `messenger-gateway` Edge Function.
- The Worker already proxies `/api/messenger/*` and `/webhooks/messenger/*` to that gateway.
- The existing webhook writes message history to Supabase `message_logs` and optionally mirrors to legacy Supabase chat tables when a legacy internal conversation is linked.
- The previous legacy bridge does not write into D1 `chat_v2_messages`.

## Implemented on this branch

1. Added `src/features/chat/MessengerInboxPanel.tsx`, opened from the main Chat page by an owner/admin-only action.
2. The panel lists Telegram/Bale destinations whose purpose is `inbox`; it intentionally excludes `file_archive`, `daily_report`, and other operational destinations.
3. Private chats received by Telegram or Bale bots are discovered as disabled inbox contacts. They are not enabled for message delivery automatically.
4. An owner/admin can enable a discovered inbox chat from the panel. Inbox mappings can exist without linking to a legacy internal conversation. The new Supabase migration `20261206120000_messenger_inbox_optional_internal_conversation.sql` relaxes the old database check for `inbox` only; shipment notification purposes still require a canonical conversation.
5. The existing message-log API now accepts `connectionId`, `chatId`, and `limit` filters so the panel loads only the selected chat's history.
6. Text replies use the existing authenticated `/api/messenger/messages` route and the existing Vault-backed provider gateway.
7. For standalone inbox chats, inbound files are not copied into Supabase Storage or duplicated into File Manager metadata. The panel shows an attachment notice only; existing shipment/file-archive workflows remain separate.
8. Added `test/messenger-chat-inbox.test.ts` for private-chat discovery, standalone inbox configuration, filtered history, destination separation, and Chat-page entry point.

This is an embedded messenger inbox within the Chat page, but it is intentionally a separate inbox panel from the D1 internal conversation records. It does not claim that external messages have been imported into `chat_v2_messages`.

## Important platform limitations

- Telegram/Bale bot APIs expose conversations and messages delivered to the bot and permitted by the provider. They do not expose a user's complete personal contact list or arbitrary private-account history from before bot interaction.
- A private chat appears after the user sends the bot a message (or `/start`). An owner/admin must enable it before the site will accept it as an inbox destination.
- The current panel supports text replies. File archive and file transfer remain in the existing messenger integration workflows; files are not copied into storage by the standalone inbox.

## Validation and release gate

- GitHub Actions run `47645503073` completed its unit-test step successfully. Typecheck, lint, production build, Worker dry-run, Deno checks, and the remaining integration checks were still running when this record was updated. Do not mark CI fully passed until the latest head completes all required checks.
- The branch is draft-only and has not been merged or deployed.
- No messenger credentials, Vault secrets, existing webhook registrations, production records, or D1 data were changed.
- No new paid service, external storage, or D1 migration was introduced.
