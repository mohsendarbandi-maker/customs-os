# Customs OS — Telegram file archive foundation release

Date: 2026-12-18

## Approved release scope

This code-only release ships the Telegram file archive bridge merged in PR #364:
- Merge commit: `d95e416f9e21eb7817d23952918dca71084f7eab`
- Worker uses fixed Telegram/Bale secret resolver names; no tokens are read from D1.
- The new Messenger upload route requires an enabled Telegram connection and an enabled same-organization `file_archive` chat.
- File Manager folder ownership is checked against the chat's shipment/client/root scope.
- Existing File Manager upload idempotency and Telegram receipt reconciliation are reused.
- New binary uploads record `file_assets`, `file_locations`, File Manager document metadata, and Messenger message metadata in D1.
- Downloads validate the stored Telegram connection before resolving the fixed token.

## Production safety state

- `MESSENGER_PORT_ENABLED=false`
- `CRON_MESSENGER_OUTBOX_ENABLED=false`
- `CRON_MESSENGER_DAILY_REPORT_ENABLED=false`
- `CRON_MESSENGER_ARCHIVE_ENABLED=false`
- Legacy Messenger and File Manager compatibility paths remain the default.
- D1 migrations `0025_messenger_worker_gateway.sql` and `0026_messenger_fixed_worker_secrets.sql` are **not applied** by this release.
- No Worker secret is created, changed, read or deleted.
- No Telegram/Bale webhook is registered or changed.
- No Production D1 row, Supabase row, or Storage object is migrated, moved or deleted.
- Historical Supabase Storage archival, transfer endpoints, VAPID push, and Cron integration are not part of this release.

## Validation before release

- PR #364 CI on head `91cfa16e7bcbd1fd014374ba32464a8cc5c36761`: unit tests, SQLite migration verifiers, PostgreSQL concurrency/rollback/RLS/digest contracts, typecheck, lint, production build, Deno checks, compatibility function checks, and Worker dry-run passed.
- Read-only runtime dependency inventory passed.
- Mobile viewport-specific smoke was skipped by the workflow condition and is not claimed.
- A real Telegram file upload/download round-trip in Staging remains outstanding because the GitHub Preview environment lacks an admin login credential for that controlled probe.

## Rollback

Revert this release commit or roll the Cloudflare Worker back to the previous production version. No schema or data rollback is required: the release does not apply D1 migrations or enable the new Messenger route.
