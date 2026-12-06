# Supabase Removal Inventory

Snapshot: `main` at `f6f7512fe4d64c394dff7c98d73ed04d31d472ed` (2026-12-05 UTC)  
Inventory PR branch: `chore/supabase-removal-inventory`

## Purpose and safety boundary

This document is the baseline for removing every runtime dependency on Supabase while preserving the existing Cloudflare D1 data model. It is an inventory only: no D1 table is dropped, renamed, recreated, or rewritten; no production Worker route, secret, domain, or deployment is changed.

The current production Worker name is `customs`, and the target D1 binding is `CUSTOMS_AUTH_DB`. Migration steps must remain isolated in small pull requests. Each PR must keep existing D1 table definitions and data intact.

## Scan method

The read-only scanner is `scripts/audit-cloudflare-dependencies.mjs`, invoked with:

```sh
npm run audit:cloudflare-deps
```

The scanner covers runtime TypeScript/JavaScript under `src/`, `worker/`, and local Edge Function source under `supabase/functions/`, plus `package.json`, `wrangler.jsonc`, and `wrangler.migration-staging.jsonc`. It excludes tests, build output, installed dependencies, documentation, and historical SQL migration files. It does not read environment-variable values, secrets, or make network calls.

The scan identifies generic Supabase mentions, SDK imports, all statically named `SUPABASE_*` symbols, legacy `/(auth|rest|storage|realtime|functions|graphql)/v1` path literals, PostgREST table calls, RPC calls, Edge Function invocations/wrappers, Storage buckets, Realtime channels, Auth methods, and literal `*.supabase.co` hosts.

A static scan cannot discover dynamically assembled paths/names, indirect calls that evade the patterns, runtime traffic, or production configuration outside the checked-in repository. The CI-generated report is the source of exact counts and per-file callsites for this snapshot; do not substitute historical counts from earlier migration reports.

## Confirmed runtime dependency locations

| Location | Confirmed dependency | Required migration action |
|---|---|---|
| `src/lib/supabase.ts` | Instantiates `@supabase/supabase-js`; reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; configures Auth persistence/refresh; keeps PostgREST read caching and an RPC offline-queue wrapper | Replace the SDK facade and its callers with typed same-origin Worker APIs; retain offline semantics through explicit idempotent commands and D1-backed cache scope |
| `src/lib/supabaseAuthFetch.ts` | Legacy Auth refresh/retry transport used by the SDK facade | Retire after all Auth callers use D1 sessions |
| `src/context/AuthContext.tsx` | Auth context depends on the legacy Supabase client/session contract | Use `/api/auth/*` and D1 profile/session APIs; verify restore, expiry, logout, device sessions, and role/profile mapping |
| `src/lib/edgeFunction.ts` | Legacy Edge Function invocation helper and Supabase session dependency | Replace calls with named Worker endpoints; do not preserve a generic forwarding tunnel |
| `src/features/chat/` | Chat API/UI includes Supabase data/RPC/Storage/Realtime integration; `ChatPage.tsx` directly imports the compatibility client | Route all conversations, messages, attachments, delivery state, push, and presence/typing through D1-backed Worker APIs; use polling (or a separately reviewed Worker-native transport) instead of Supabase Realtime |
| `src/features/reminders/` | Reminder data, RPC, push-subscription and Realtime integration | Port reminder CRUD/completion and subscription APIs to D1; replace Realtime with polling; move scheduled delivery to Workers Cron Triggers |
| `src/pages/` and `src/components/` | Operational pages and shared workflow components contain additional Supabase table/RPC/Storage/Edge Function calls | Migrate each caller only when the matching D1 endpoint and authorization/transaction tests exist; preserve existing workflows and forms |
| `worker/index.ts` | Imports `worker/supabaseAuthProxy.ts`; `Env` declares `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SECRET_KEY`; contains legacy Auth/REST/Storage/Realtime/Functions proxy routing and Edge Function forwarding | Replace the legacy catch-all with the specified 410 JSON response; remove the proxy module and Supabase fields only after frontend callers are migrated |
| `worker/supabaseAuthProxy.ts` | Adds Supabase-specific Auth headers for token requests | Delete in the Worker-proxy retirement PR |
| `package.json` | Runtime dependency `@supabase/supabase-js`; Supabase CLI type-generation script | Remove the dependency and script after the last source import and generated-type dependency are removed |
| `wrangler.jsonc` | Defines `SUPABASE_URL` and `SUPABASE_ANON_KEY`; Worker-first paths include legacy proxy route families | Remove Supabase vars and obsolete proxy path entries in the Worker retirement PR |
| `wrangler.migration-staging.jsonc` | D1 migration directory is currently `supabase/migrations-cloudflare`; this is a path dependency, not a runtime Supabase API call | Preserve every existing D1 migration file. Move the directory to a neutral path and update Wrangler configuration before any removal of the `supabase/` directory |
| `supabase/functions/` | Local source exists for a subset of deployed Edge Functions | Port the available source into Worker-native modules and retire the Supabase forwarder only after callsites and scheduled/webhook behavior pass D1 staging tests |

## Local Edge Function source inventory

The current repository tree contains local source folders for:

- `ai-assistant`
- `ai-core`
- `ai-operator`
- `knowledge-ai`
- `messenger-gateway`
- `owner-console`
- `scan-chat-file`
- `send-chat-push`
- `send-reminders`

The previously recorded deployed inventory contains 16 functions, including the additional `release-quarantined-chat-files` function. The following deployed function sources are **not present** in the current `supabase/functions/` tree and must be obtained or explicitly retired before Step 6 can be completed:

- `customs-circular-ingestor`
- `knowledge-memory-worker`
- `ai-voice`
- `sync-vessel-ais`
- `sync-vessel-ais-v2`
- `vessel-multi-source`
- `release-quarantined-chat-files`

These names are source-recovery requirements, not proof that the corresponding functions are currently receiving traffic. Confirm their live/deployed status and obtain authoritative source exports before porting them. Do not invent replacements from function names alone.

## Existing D1 and migration constraints

- `CUSTOMS_AUTH_DB` is already declared in the production Worker `Env`; the D1 APIs currently present in `worker/` must be preserved and extended.
- `supabase/migrations-cloudflare/` contains Cloudflare/D1 migration SQL and is referenced by the staging Wrangler config. Its path must be relocated before the final acceptance rule “no Supabase references outside docs” can be met.
- `supabase/legacy-migrations/` contains the historical PostgreSQL schema/RPC definitions needed to reproduce business behavior. Treat it as read-only source material during RPC porting. It must not be blindly executed against D1 or used to drop/rebuild existing D1 tables.
- The RPCs listed in the migration plan are business transactions, not mechanical SQL translations. Each TypeScript implementation must validate the current D1 schema, preserve tenant/role checks and immutable audit behavior, and use D1 batch semantics where supported.
- Current D1 APIs are partial. Existing endpoints are not evidence of full functional parity. Do not route a page to D1 until the required read/write contract, authorization boundary, error behavior, and regression tests exist.

## Migration order and acceptance gates

1. Complete this inventory and retain the generated CI report with the PR.
2. Disable the legacy API proxy only after confirming the precise 410 behavior and removing the frontend's dependency on those paths in separate, reviewable steps.
3. Move `/api/webrtc/ice` authentication to `resolveD1AuthProfile(request, env.CUSTOMS_AUTH_DB)`.
4. Migrate frontend callers by feature area to existing or newly added D1 endpoints; replace Realtime with bounded polling.
5. Port each named Postgres RPC to TypeScript/D1 with authorization, transaction and regression coverage.
6. Port/recover each Edge Function in the user-specified priority order; remove `/api/edge/*` only after no frontend or webhook caller depends on it.
7. Recreate required secrets in Worker secret storage. Never copy Supabase Vault values, secret values, or tokens into Git. Generate a new VAPID key pair and require push clients to subscribe again.
8. Verify no runtime Supabase symbols, SDK imports, Supabase host requests, or legacy API paths remain; run `wrangler deploy --dry-run` and authenticated D1 login, shipments, and chat acceptance tests.

## Current status

- [x] Repository and current `main` source inspected read-only.
- [x] Confirmed legacy frontend SDK, Worker proxy, environment bindings, and Wrangler variables remain.
- [x] Identified the local Edge Function source folders and missing source set.
- [ ] Attach the fresh CI-generated path-by-path scanner output to this inventory PR.
- [ ] No runtime dependency has been removed in this inventory step.
