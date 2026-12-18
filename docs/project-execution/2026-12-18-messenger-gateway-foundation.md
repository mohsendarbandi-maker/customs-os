# Customs OS — Messenger Worker foundation deployment checkpoint

Date: 2026-12-18

## Approved release scope

This push releases the code-only foundation merged from PR #362 (merge commit `e57dea671de39bc2dc3dc519ab8e3072ae909a8d`).

Included in that commit:
- Worker-native Telegram/Bale gateway code behind `MESSENGER_PORT_ENABLED=false`.
- Additive D1 migrations `0025_messenger_worker_gateway.sql` and `0026_messenger_fixed_worker_secrets.sql`; neither migration is applied to Production by this release.
- Atomic chat-message and messenger-outbox enqueue batch, used only after the messenger port is separately enabled.
- SQLite migration verifier and CI coverage.

## Production safety state

- `MESSENGER_PORT_ENABLED`, `CRON_MESSENGER_OUTBOX_ENABLED`, `CRON_MESSENGER_DAILY_REPORT_ENABLED`, and `CRON_MESSENGER_ARCHIVE_ENABLED` remain false.
- No Production D1 migration is run.
- No Worker secret is created, changed, read, or deleted.
- No Telegram/Bale webhook is registered or changed.
- Existing Supabase proxy paths remain the default runtime route.
- No user or business data is migrated or modified by this release.

## Validation before release

- PR #362 `verify-chat-modern-final` passed on head `037937593733bfcd7f45a237bc2b1ae954a5d249`.
- Read-only runtime dependency inventory passed.
- Tests include unit tests, SQLite verification for both messenger migrations, TypeScript, lint, production build, Deno checks, and Worker dry-run.
- Production deployment workflow must additionally complete its live custom-domain, protected API, D1 session, Messenger auth-boundary, PWA, static asset, and browser runtime smoke checks.

## Rollback

Revert the release commit or roll back the Worker to the previous production version. No schema/data rollback is required because this release does not apply D1 migrations or enable the new gateway.
