# Customs OS — D1-first WebRTC ICE authentication release

Date: 2026-12-19

## Release scope

This release deploys PR #370, merge commit `8266f7ee55ead70a6d88f37b60bfed4bfa54c1b9`.

- The `/api/webrtc/ice` Worker route now attempts authentication through the existing HttpOnly D1 session and `resolveD1AuthProfile` before using its unchanged legacy bearer-token compatibility check.
- D1-authenticated users receive ICE settings without a Supabase Auth `/auth/v1/user` call for this endpoint.
- Users who have not yet moved to D1 sessions continue through the original Supabase bearer/apikey route.
- The browser requests ICE settings with `credentials: 'same-origin'`, so the D1 HttpOnly cookie is included even when no legacy Supabase access token exists.
- STUN, Cloudflare TURN temporary credentials, one-hour TTL and no-store response behavior are preserved.

## Validation

- PR #370 `verify-chat-modern-final` passed (run `50500185258`): unit tests, SQLite migration verifiers, PostgreSQL concurrency/rollback/RLS/digest contracts, typecheck, lint, production build, Deno checks, compatibility function checks and Worker dry-run.
- Read-only runtime dependency inventory passed (run `50500194655`).
- Main push Build run `50500422086` passed: npm test, typecheck, lint and build.
- The workflow's mobile-specific local smoke steps were skipped by branch conditions; this release does not claim that those skipped checks passed.

## Compatibility and scope boundary

- Voice-call signaling still uses Supabase Realtime and existing Supabase profile/call RPC/table operations. This is an ICE-authentication subpath migration only, not a full WebRTC/Supabase cutover.
- The old Supabase bearer/apikey ICE validation remains in the same Worker route as a fallback for legacy sessions and temporary D1 lookup outages.
- The repository CI guard `Prevent new Supabase runtime dependencies` passed. No additional Supabase environment-variable reference was introduced in a new source file.
- No D1 migration, D1 row write, Production secret change, webhook update, Messenger/Cron flag change or Supabase shutdown was performed.

## Production safety and rollback

- `CUSTOMS_AUTH_DB` remains bound to the existing Production D1.
- `MESSENGER_PORT_ENABLED=false`.
- `CRON_MESSENGER_OUTBOX_ENABLED=false`.
- `CRON_MESSENGER_DAILY_REPORT_ENABLED=false`.
- `CRON_MESSENGER_ARCHIVE_ENABLED=false`.
- No migration is applied by this release; Production D1 remains at its existing migration history until a separately validated migration is necessary.
- Rollback: redeploy the previous Worker version from Cloudflare deployment history or revert the release commit. There is no schema/data rollback requirement for this code-only change.
