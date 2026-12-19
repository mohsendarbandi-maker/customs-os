# Customs OS — Telegram document retrieval and website chat bridge

Date: 2026-12-19

## Release scope

- PR #380 merged as `2aa25df31002787a69efce87c76ca3334e7911a8`.
- Telegram document retrieval now retries Bot API `getFile` with form POST, GET query, and JSON POST, follows provider redirects, and recognizes Cloudflare timeout errors.
- The existing Telegram file route continues to stream the file from Telegram; no duplicate binary storage is introduced.
- Website chat now surfaces the external platform for mapped conversations and bridges inbound Telegram messages only from enabled `inbox` mappings.
- Website replies are queued for enabled `inbox` mappings and processed immediately through the durable Messenger outbox. Archive and daily-report destinations are excluded from normal chat delivery.
- Existing D1 mappings and conversation IDs are reused; no D1 schema or production data migration is required.

## Production data verification

- The reported shipment contains Telegram-archived documents with stored Telegram file IDs and an active Telegram connection.
- The reported 5.15 MB PDF is below the Telegram Bot API's 20 MB file download limit.
- The mapped Telegram inbox conversation already exists in `chat_v2_conversations` and has active members.
- The archive group remains an archive destination and is not bridged into the ordinary website chat.

## Validation

- PR #380 CI passed: unit tests, typecheck, lint, production build, mobile chat smoke, Messenger checks, and Cloudflare Worker dry-run.
- Production deployment is intentionally gated by the `[deploy-approved]` commit convention; this commit authorizes the release workflow for the merged fix.
- No secrets or tokens were exposed. No D1 schema or data changes were performed.
