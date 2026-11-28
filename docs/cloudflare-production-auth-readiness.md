# Production native-auth readiness audit

**Audit date:** 2026-11-28  
**Read-only GitHub Actions run:** [46176324945](https://github.com/mohsendarbandi-maker/customs-os/actions/runs/46176324945)  
**Audit branch:** `rebuild/cloudflare-native-auth`

## Confirmed live Production Worker state

The audit used the existing Production-scoped Cloudflare API credentials. It read Worker version settings, the account D1 database inventory, Worker secret *names and types only*, and unauthenticated GET requests to the native session endpoint. It did not read secret values, D1 rows, Supabase endpoints, or operational data, and it made no resource changes.

The deployed Worker `customs` reported these bindings:

- `ASSETS` — `assets`
- `SUPABASE_ANON_KEY` — `plain_text`
- `SUPABASE_SECRET_KEY` — `secret_text`
- `SUPABASE_URL` — `plain_text`

**No `CUSTOMS_AUTH_DB` D1 binding was present.**

The account D1 inventory returned only:

- `customs-os-migration-staging` — `b938fa3c-4995-4d27-aeda-f72f2f484a3c`

No Production D1 database was listed. The Staging D1 is not an acceptable Production substitute.

The Production Worker `customs` secret inventory contained only:

- `SUPABASE_SECRET_KEY` — `secret_text`

It did **not** contain `CUSTOMS_ADMIN_PASSWORD`, `AUTH_BOOTSTRAP_PASSWORD`, or `AUTH_PEPPER`. The user may have stored an administrator password on a different Worker (for example the separate Staging Worker) or in another Cloudflare secret facility; Worker secrets are scoped to their target Worker, and this audit only confirms what is attached to Production Worker `customs`.

Unauthenticated GET requests returned HTTP 200 but non-JSON responses for both:

- `https://darbandicommercial.ir/api/auth/session`
- `https://mobile.darbandicommercial.ir/api/auth/session`

The native auth endpoint should return JSON (normally `{ authenticated: false }` for a visitor without a session). The observed non-JSON response means these paths currently fall through to the SPA/static response in the deployed Production Worker; the D1 auth route is not active there.

## Why the reported login error persists

The Production build workflow still injects `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, does not set `VITE_CUSTOMS_AUTH_BACKEND=cloudflare`, and its deployment smoke tests explicitly check the same-origin `/auth/v1`, PostgREST, Storage, and Realtime proxy paths. In `LoginPage.tsx`, builds without the Cloudflare-native flag still call the legacy provider sign-in method. The native D1 login path is present in the migration branch and Staging workflow, not enabled by the live Production build.

This makes the user's `Database error querying schema` consistent with the currently deployed legacy authentication route. No Supabase endpoint or database was contacted to validate the backend error itself.

## Secret-name compatibility

The native Worker route originally expected the Worker secret `AUTH_BOOTSTRAP_PASSWORD`, whereas the Staging workflow supplies the existing administrator secret as `CUSTOMS_ADMIN_PASSWORD` and maps it to the API's bootstrap input. The migration branch now accepts `CUSTOMS_ADMIN_PASSWORD` as a compatibility alias for `AUTH_BOOTSTRAP_PASSWORD`; the new route test verifies the alias reaches the bootstrap handler. This code change does not provision a Production secret.

The native route still requires both:
- a Production D1 binding named `CUSTOMS_AUTH_DB`;
- a Worker secret named `AUTH_PEPPER`.

The one-time administrator bootstrap secret must also be attached to Worker `customs` when enrollment is still required. A secret attached to the Staging Worker is not inherited by Production.

## Release blockers

Production login must not be switched until all of these are true:

1. Create and identify a **separate Production D1**. Never bind Production to `customs-os-migration-staging`.
2. Apply the versioned schema and import a verified Production-safe source export, including the existing active administrator profile and organization. The available historical snapshot was incomplete (24 tables / 668 records) and does not prove complete operational-data parity.
3. Attach `AUTH_PEPPER` to Worker `customs` and attach the one-time administrator bootstrap secret only if the existing D1 account has not yet been enrolled.
4. Add the `CUSTOMS_AUTH_DB` binding to the Production Worker and explicitly enable `VITE_CUSTOMS_AUTH_BACKEND=cloudflare` in the Production build after D1 API/data parity gates pass.
5. Replace the remaining Supabase table/RPC/Edge Function/Storage/Realtime callsites before removing the SDK, proxy routes, `SUPABASE_*` environment bindings, and production deployment checks.

The latest read-only source scan counted 720 recognized legacy runtime callsites across 90 files: 64 table references, 76 RPCs, 6 Edge Function names, 5 function wrappers, 4 Storage buckets, 7 Realtime patterns and 6 Auth methods. This is not a one-line login configuration fix.

## Safety boundary

- No Production Worker, route, D1 database, secret, domain, or traffic was modified by this audit.
- No Supabase endpoint, database, Auth service, or secret was accessed.
- No TinyFish test was run.
- The Production domain remains on its current deployment until the Production D1 data and application cutover gates are satisfied.
