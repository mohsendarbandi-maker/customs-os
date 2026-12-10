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
7. Recreate required secrets in Worker secret storage. Never copy Supabase Vault values, secret values, or tokens into Git. Preserve the existing VAPID public/private key pair during migration; do not regenerate keys or force clients to resubscribe.
8. Verify no runtime Supabase symbols, SDK imports, Supabase host requests, or legacy API paths remain; run `wrangler deploy --dry-run` and authenticated D1 login, shipments, and chat acceptance tests.

## Current status

- [x] Repository and current `main` source inspected read-only.
- [x] Confirmed legacy frontend SDK, Worker proxy, environment bindings, and Wrangler variables remain.
- [x] Identified the local Edge Function source folders and missing source set.
- [x] Attach the fresh CI-generated path-by-path scanner output to this inventory PR (run `47670139620`, artifact `15995674529`).
- [x] No runtime dependency has been removed in this inventory step; this PR is inventory/tooling only.

## Fresh CI inventory snapshot — 2026-12-06

The pull-request inventory workflow completed successfully on 2026-12-06 at 15:58:38 UTC.

- Workflow run: `47670139620` (job `146147111187`, conclusion `success`).
- Machine-readable artifact: `customs-os-read-only-runtime-inventory`, artifact ID `15995674529` (7-day retention).
- Source/config files scanned: **237**.
- Files with one or more recognized references: **115**.
- Pattern matches: **1,802**. This aggregate deliberately includes overlapping broad word matches (for example, mentions in comments and docs-like source strings); it is not a count of API calls.
- Scan was static and read-only; it made no external requests and read no secret values.

| Pattern category | Distinct literal identifiers / references |
|---|---:|
| Supabase words (unique spellings) | 2 |
| SDK import form | 1 |
| SDK package | 1 |
| `SUPABASE_*` identifiers (not all are secrets) | 9 |
| Legacy API v1 path literals | 16 |
| PostgREST table names | 64 |
| RPC names | 76 |
| Literal Edge Function names | 6 |
| Edge Function wrapper names | 5 |
| Storage bucket names | 4 |
| Realtime channel patterns | 7 |
| Auth method names | 5 |
| Literal `*.supabase.co` hosts | 1 |

### Exact environment/config identifiers found

`SUPABASE_ANON_KEY`, `SUPABASE_AUTH_STORAGE_KEY`, `SUPABASE_AUTH_WORKER_USER_AGENT`, `SUPABASE_SECRET_KEY`, `SUPABASE_SECRET_KEYS`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_URL`.

The scanner deliberately reports identifier names only. It does not read or print their values. Some identifiers are code constants or names referenced by Edge Function source, not necessarily deployed Worker environment bindings.

### Exact legacy API path literals

- `/auth/v1/token`
- `/auth/v1/token.`
- `/auth/v1/user`
- `/functions/v1/`
- `/functions/v1/${encodeURIComponent(name)}`
- `/functions/v1/ai-assistant`
- `/functions/v1/messenger-gateway`
- `/functions/v1/sync-vessel-ais`
- `/functions/v1/sync-vessel-ais-v2`
- `/functions/v1/vessel-multi-source`
- `/rest/v1/`
- `/rest/v1/profiles`
- `/storage/v1`
- `/storage/v1/object/customs-knowledge/`
- `/storage/v1/upload/resumable`
- `/storage/v1/upload/resumable/`

No literal `/realtime/v1` or `/graphql/v1` path was found in the scanned source/config files. This is not proof that no dynamically assembled request can use those paths.

Literal host found: `https://bjngfgiecvihofemptub.supabase.co`.

### Full path-by-path manifest

Each path below had at least one match. Category labels correspond to the scanner's machine-readable `categories` keys. The scan is not an import-graph proof; some files contain documentation/comments, type references, or legacy helpers rather than a live call from an active screen.

#### Root/config, components, context, feature modules, hooks and libraries

| File | Recognized categories |
|---|---|
| `package.json` | `supabaseMentions`, `supabaseSdkPackage` |
| `src/components/AIOperatorPanel.tsx` | `supabaseMentions`, `tables`, `edgeFunctionWrappers`, `storageBuckets` |
| `src/components/AIWorkspace.tsx` | `supabaseMentions`, `tables`, `edgeFunctionWrappers`, `storageBuckets`, `authMethods` |
| `src/components/AIWorkspaceUploadQueue.tsx` | `supabaseMentions`, `tables`, `edgeFunctions`, `storageBuckets`, `authMethods` |
| `src/components/CloudSyncStatus.tsx` | `supabaseMentions`, `tables`, `authMethods` |
| `src/components/CustomsDeclarationWorkflow.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/components/CustomsExportWorkflow.tsx` | `supabaseMentions`, `tables` |
| `src/components/CustomsOtherRegimeWorkflow.tsx` | `supabaseMentions`, `tables` |
| `src/components/CustomsStageDocumentAI.tsx` | `supabaseMentions`, `tables`, `edgeFunctionWrappers`, `authMethods` |
| `src/components/CustomsTemporaryImportWorkflow.tsx` | `supabaseMentions`, `tables` |
| `src/components/CustomsTransitReimportWorkflow.tsx` | `supabaseMentions`, `tables` |
| `src/components/CustomsWorkflowAuditHistory.tsx` | `supabaseMentions`, `tables` |
| `src/components/LatestShipmentStatuses.tsx` | `supabaseMentions`, `tables` |
| `src/components/MaritimeDirectoryPanel.tsx` | `supabaseMentions`, `tables`, `authMethods` |
| `src/components/MaritimeTab.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/components/OperationalAlertsDropdown.tsx` | `supabaseMentions`, `tables` |
| `src/components/QueryCachePersistence.tsx` | `supabaseMentions` |
| `src/components/SessionLifecycle.tsx` | `supabaseMentions`, `tables`, `realtimeChannels` |
| `src/components/SessionManagementPanel.tsx` | `supabaseMentions`, `tables`, `rpc`, `realtimeChannels`, `authMethods` |
| `src/components/SettingsPersistenceBridge.tsx` | `supabaseMentions`, `tables` |
| `src/context/AuthContext.tsx` | `supabaseMentions`, `supabaseImports`, `supabaseSdkPackage`, `supabaseEnvNames`, `tables`, `authMethods` |
| `src/features/chat/ChatPage.tsx` | `supabaseMentions`, `tables`, `storageBuckets`, `realtimeChannels` |
| `src/features/chat/ChatQuickNav.tsx` | `supabaseMentions`, `tables` |
| `src/features/chat/ChatSettingsPanel.tsx` | `supabaseMentions`, `tables` |
| `src/features/chat/api.ts` | `supabaseMentions`, `supabaseEnvNames`, `legacyV1Paths`, `tables`, `rpc`, `storageBuckets`, `authMethods` |
| `src/features/chat/push.ts` | `supabaseMentions`, `rpc` |
| `src/features/chat/voiceCall.ts` | `supabaseMentions`, `supabaseEnvNames`, `tables`, `rpc`, `realtimeChannels`, `authMethods` |
| `src/features/file-manager/FileManagerFilePicker.tsx` | `supabaseMentions`, `tables` |
| `src/features/finance/ShipmentCostsPanel.tsx` | `supabaseMentions`, `tables`, `rpc`, `storageBuckets` |
| `src/features/reminders/AddReminderButton.tsx` | `supabaseMentions`, `rpc` |
| `src/features/reminders/RemindersHomeCard.tsx` | `supabaseMentions`, `tables` |
| `src/features/reminders/RemindersPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `realtimeChannels`, `authMethods` |
| `src/features/reminders/push.ts` | `supabaseMentions`, `tables`, `rpc`, `edgeFunctionWrappers`, `authMethods` |
| `src/features/reminders/reminderCore.ts` | `supabaseMentions`, `tables` |
| `src/hooks/useCaseSelectorData.ts` | `supabaseMentions`, `tables` |
| `src/lib/authSessionErrors.ts` | `supabaseMentions` |
| `src/lib/authStorage.ts` | `supabaseMentions` |
| `src/lib/customsChecklistStatus.ts` | `supabaseMentions` |
| `src/lib/customsDeclarationWorkflow.ts` | `supabaseMentions` |
| `src/lib/customsPendingTasks.ts` | `supabaseMentions` |
| `src/lib/edgeFunction.ts` | `supabaseMentions`, `supabaseEnvNames`, `legacyV1Paths`, `authMethods` |
| `src/lib/fileManager.ts` | `supabaseMentions`, `supabaseEnvNames`, `tables`, `authMethods` |
| `src/lib/fileManagerPortableSyncService.ts` | `supabaseMentions`, `tables` |
| `src/lib/offlineQueue.ts` | `supabaseMentions`, `supabaseImports`, `supabaseSdkPackage` |
| `src/lib/ownerConsole.ts` | `supabaseMentions`, `edgeFunctionWrappers` |
| `src/lib/supabase.ts` | `supabaseMentions`, `supabaseImports`, `supabaseSdkPackage`, `supabaseEnvNames`, `legacyV1Paths`, `authMethods` |
| `src/lib/supabaseAuthFetch.ts` | `supabaseMentions` |

#### Frontend pages and service worker

| File | Recognized categories |
|---|---|
| `src/pages/AdvancedSettingsPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CaseAlertPanel.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CaseAlertsPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CaseDeletePage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/CaseDocumentManagementPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CaseOperationsPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/CaseStagePage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CaspianMaritimePage.tsx` | `supabaseMentions`, `tables`, `edgeFunctions` |
| `src/pages/ClientDocumentManagerPage.tsx` | `supabaseMentions`, `tables`, `authMethods` |
| `src/pages/ControlCenterPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/CustomsAccountingVoucherPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/CustomsAccountingVoucherPrintPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CustomsDocumentManagerPage.tsx` | `supabaseMentions`, `tables`, `authMethods` |
| `src/pages/CustomsOfficesPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/CustomsPendingReportPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/DashboardPage.tsx` | `supabaseMentions`, `rpc` |
| `src/pages/DeclarationChecklistPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/DeclarationOperationsChecklistPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/DeclarationRegistrationPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `storageBuckets` |
| `src/pages/DesktopHomePage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/DocumentExtractionPage.tsx` | `supabaseMentions`, `tables`, `storageBuckets`, `authMethods` |
| `src/pages/DutiesCalculationPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/EnterpriseERPPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/ExitPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `authMethods` |
| `src/pages/FileManagerPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `edgeFunctions` |
| `src/pages/FinancePage.tsx` | `supabaseMentions`, `tables`, `rpc`, `storageBuckets` |
| `src/pages/FinanceShipmentPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/KnowledgeCenterPage.tsx` | `supabaseMentions`, `tables`, `edgeFunctions`, `storageBuckets`, `authMethods` |
| `src/pages/KnowledgeCenterV2Page.tsx` | `supabaseMentions`, `supabaseEnvNames`, `legacyV1Paths`, `tables`, `edgeFunctions`, `storageBuckets`, `authMethods` |
| `src/pages/MainMenuPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/MaritimePage.tsx` | `supabaseMentions`, `tables`, `rpc`, `authMethods` |
| `src/pages/MessengerIntegrationsPage.tsx` | `supabaseMentions`, `supabaseEnvNames`, `authMethods` |
| `src/pages/OfficeAutomationPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/OperationsPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `storageBuckets` |
| `src/pages/PaymentRequestPrintPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/PdfStudioPage.tsx` | `supabaseMentions`, `tables`, `storageBuckets`, `authMethods` |
| `src/pages/PermitRulesPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/PreDeclarationPage.tsx` | `supabaseMentions`, `supabaseEnvNames`, `tables`, `edgeFunctions`, `storageBuckets`, `authMethods` |
| `src/pages/SettingsEnterprisePage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/ShareImportPage.tsx` | `supabaseMentions`, `supabaseEnvNames`, `tables`, `authMethods` |
| `src/pages/ShipmentCaseLinkPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/ShipmentFirstPage.tsx` | `supabaseMentions`, `tables`, `rpc`, `edgeFunctionWrappers`, `authMethods` |
| `src/pages/ShipmentReportsPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/ShipmentShowcasePage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/ShippingManagementPage.tsx` | `supabaseMentions`, `tables` |
| `src/pages/ValuationPage.tsx` | `supabaseMentions`, `tables`, `rpc` |
| `src/pages/VesselMultiSourcePage.tsx` | `supabaseMentions`, `edgeFunctions` |
| `src/pages/VesselSearchPage.tsx` | `supabaseMentions`, `edgeFunctions` |
| `src/pages/VesselTrackingPage.tsx` | `supabaseMentions`, `tables` |
| `src/sw.ts` | `supabaseMentions` |
| `src/types/supabase.ts` | `supabaseMentions` |

#### Local Edge Function source, Worker and Wrangler configuration

| File | Recognized categories |
|---|---|
| `supabase/functions/ai-assistant/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/ai-core/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/ai-operator/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/knowledge-ai/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/messenger-gateway/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/owner-console/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/scan-chat-file/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/send-chat-push/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `supabase/functions/send-reminders/index.ts` | `supabaseMentions`, `supabaseSdkPackage`, `supabaseEnvNames` |
| `worker/cloudflare-auth-profile.ts` | `supabaseMentions`, `legacyV1Paths` |
| `worker/customs-declaration-workflow-api.ts` | `supabaseMentions` |
| `worker/declaration-exit-api.ts` | `supabaseMentions` |
| `worker/index.ts` | `supabaseMentions`, `supabaseEnvNames`, `legacyV1Paths` |
| `worker/migration-staging.ts` | `supabaseMentions`, `legacyV1Paths` |
| `worker/supabaseAuthProxy.ts` | `supabaseMentions`, `supabaseEnvNames`, `legacyV1Paths` |
| `wrangler.jsonc` | `supabaseMentions`, `supabaseEnvNames`, `supabaseHosts` |
| `wrangler.migration-staging.jsonc` | `supabaseMentions` |

### Inventory interpretation and sequencing constraints

- The path list is deliberately broader than active frontend imports. It includes a local source tree for Edge Functions, Worker proxy/helper code, a service worker, and generated TypeScript types.
- The scanner found **one literal Supabase host** in checked-in config, not a request capture. Dynamic URLs can still be assembled at runtime; final acceptance must include code search and browser/network tests.
- The 76 RPC names are not limited to the 14 requested for the initial business-workflow port. The other RPCs include finance, chat, reminders, push, sessions, and knowledge operations. Each must either be ported or removed with its caller; removing the SDK alone is insufficient.
- The 64 table references include direct SDK table names. They are not a complete D1 schema inventory and must not be used to alter or rebuild existing D1 tables.
- The current staging Wrangler config points its D1 migration directory at `supabase/migrations-cloudflare`. Preserve that entire migration history; relocate it in a dedicated repository-only PR before deleting or renaming the directory.
- **Proxy retirement ordering:** immediately changing the legacy catch-all to HTTP 410 would break any remaining frontend or service-worker caller listed above. Complete the corresponding D1 frontend migrations and test them first; then make 410 behavior a separate deployable PR.
- Open draft PR #340 currently includes a D1-authenticated bridge that still verifies requests through a Supabase Edge Function. It must be redesigned to a Worker-native/D1-only webhook or inbox boundary before that PR can be merged as part of a no-Supabase runtime.



## Live Supabase and Production D1 correction — 2026-12-08

This section supersedes earlier assumptions in the 2026-12-06 static inventory wherever they conflict. The facts below were supplied from a read-only live Supabase inspection by the project owner on 2026-12-08, and the Production D1 table-name inventory was independently queried read-only on the same date.

### Active pg_cron jobs

All seven listed jobs are active:

| Job | Schedule | Worker target |
|---|---|---|
| send-chat-push | `* * * * *` | Every-minute dispatcher |
| send-reminders | `* * * * *` | Every-minute dispatcher |
| messenger-gateway delivery outbox | `* * * * *` | Every-minute dispatcher |
| messenger-gateway Telegram document archive | `* * * * *` | Every-minute dispatcher |
| knowledge-memory-worker / knowledge-ocr-worker | `* * * * *` | Every-minute dispatcher |
| messenger-gateway daily report | `0 15 * * *` (18:30 Tehran) | Dedicated daily Worker Cron Trigger |
| daily report retry | `*/15 * * * *` | Dispatcher due-check every 15 minutes |

`scan-chat-file` has no active pg_cron job. Do not create a scheduled Worker task for it. Preferred Worker schedule is one `* * * * *` trigger dispatching all every-minute work and the 15-minute retry when due, plus a separate `0 15 * * *` daily-report trigger. The live Worker had no Cron Triggers at the time of this audit.

### Storage inventory

All eight live Supabase Storage buckets are private:

| Bucket | Objects | Approx. size | Configured limit |
|---|---:|---:|---|
| chat-files | 64 | 69 MB | No bucket size limit |
| customs_documents | 74 | 137 MB | 50 MiB |
| customs-knowledge | 31 | 63 MB | Not provided |
| finance-receipts | 1 | 2.7 MB | 10 MiB |
| case-documents | 0 | 0 | Not provided |
| customs-documents | 0 | 0 | Not provided |
| customs_quarantine | 0 | 0 | 15 MiB |
| office-documents | 0 | 0 | Not provided |

Do not infer missing bucket limits. Earlier four-bucket inventories described buckets with objects, not the complete Storage bucket list. Preserve source objects until every archive copy is downloaded and verified by SHA-256 and byte size and explicit cleanup approval is obtained.

### Vault secret identifiers and Worker naming scheme

The owner confirms these Vault identifiers are available for transfer by the owner; values must never be copied into Git, D1, logs, or documentation:

- `messenger-telegram-access-<conn>`
- `messenger-telegram-webhook-<conn>`
- `messenger-bale-access-<conn>`
- `messenger-bale-webhook-<conn>`
- `reminder_vapid_public`
- `reminder_vapid_private`
- `knowledge_ocr_worker_secret`
- Existing per-job cron secrets

Preserve the existing VAPID public/private keys exactly. Do not rotate or regenerate them and do not force push clients to resubscribe.

For multiple connections, use D1 `messenger_connections.secret_ref` and `webhook_secret_ref` as logical identifiers only. Normalize the connection suffix to uppercase alphanumeric/underscore and resolve to Worker Secret bindings using this scheme:

- `messenger-telegram-access-<conn>` → `MESSENGER_TELEGRAM_ACCESS_<CONN>`
- `messenger-telegram-webhook-<conn>` → `MESSENGER_TELEGRAM_WEBHOOK_<CONN>`
- `messenger-bale-access-<conn>` → `MESSENGER_BALE_ACCESS_<CONN>`
- `messenger-bale-webhook-<conn>` → `MESSENGER_BALE_WEBHOOK_<CONN>`

If only one connection exists for a platform, `TELEGRAM_BOT_TOKEN` / `BALE_BOT_TOKEN` plus `TELEGRAM_WEBHOOK_SECRET` / `BALE_WEBHOOK_SECRET` are acceptable single-connection aliases. Prefer per-connection names for multi-tenant operation. The earlier live Cloudflare inspection found no Worker Secrets configured; provisioning remains an owner-controlled step. No secret values were accessed or moved in this documentation audit.

### Realtime publication tables

The live Realtime publication contains exactly these six tables:

- `chat_conversation_members`
- `chat_message_reactions`
- `chat_message_receipts`
- `chat_messages`
- `operational_reminders`
- `user_device_sessions`

Polling can replace reminders, message lists, reactions, receipts, and session revocation with bounded delay. Voice signaling, typing, and presence need a separate low-latency transport design if retained; they are not made equivalent merely by polling these six tables.

### Production D1 schema provenance

A read-only query against Production D1 `sqlite_master` returned the following code-referenced schema status, based on the 64 literal table names from the PR #341 scanner artifact:

- 36 code-referenced table names exist in Production D1.
- 12 of those have a `CREATE TABLE` in the 17 checked-in Cloudflare/D1 migrations.
- 24 exist in Production D1 but have no matching `CREATE TABLE` in those checked-in migrations.
- 28 code-referenced table names were not found in Production D1.
- Imported `legacy_*` tables are not treated as same-name operational replacements.

The full 64-table and 76-code-RPC crosswalk, including D1 status, migration provenance, and Worker route coverage, is in [`docs/supabase-d1-crosswalk.md`](supabase-d1-crosswalk.md). It maps only RPCs statically referenced by code. The live public schema has 159 functions; the authoritative full function-name file is still required before the live RPC inventory can be reconciled. No unprovided RPC names are inferred.

### Single additive D1 reconciliation migration proposal

Proposed future file: `0023_reconcile_production_schema.sql` (current checked-in directory `supabase/migrations-cloudflare/`; use `migrations/cloudflare-d1/` if the migration-directory relocation in PR #342 lands first).

The one migration is intended to contain `CREATE TABLE IF NOT EXISTS` statements for these 24 Production-D1-existing tables whose DDL provenance is missing from checked-in migrations:

`cases`, `chat_conversation_members`, `chat_conversations`, `chat_messages`, `clients`, `customs_accounting_vouchers`, `customs_declarations`, `customs_documents`, `customs_offices`, `file_manager_files`, `file_manager_folders`, `finance_cost_categories`, `finance_cost_items`, `finance_org_settings`, `financial_transactions`, `operational_reminders`, `organizations`, `profiles`, `registration_orders`, `shipment_customs_data`, `shipment_documents`, `shipments`, `shipping_lines`, `vessels`.

Do not author the SQL until the exact Production DDL, indexes, triggers, foreign keys, views, and any FTS definitions are supplied. Do not apply this migration to Production as part of the current read-only task.

### Remaining plan steps (documentation / staging work only)

2. Reconcile the live `public` RPC inventory against direct frontend and Edge Function callers; the authoritative read-only `pg_proc` query and per-name classification are appended below.
3. Receive the exact D1 DDL for the 24 schema-provenance gaps, then prepare one additive `CREATE TABLE IF NOT EXISTS` migration and validate it offline.
4. Continue feature-by-feature frontend cutover, prioritizing Chat, Finance, declarations, files, and Messenger; require typed API contracts and tenant/role regression tests.
5. Port each RPC to a Worker handler with matching validation, authorization, transaction semantics, idempotency, and tests; map every SQL write target.
6. Port active Edge Functions and all seven active scheduled jobs to Worker modules and Cron dispatch. Do not schedule `scan-chat-file` unless separately requested.
7. Provision owner-supplied Worker Secrets, preserve VAPID keys, move webhook verification to Worker-native handlers, replace Supabase Realtime where required, and complete authenticated/offline acceptance before any production cutover.

### Safety record

This update is documentation only. No Supabase or D1 schema/data, Storage object, Vault secret, pg_cron job, webhook registration, Worker secret, Worker binding, Cron Trigger, or production deployment was changed. The D1 metadata query reported `changed_db=false` and `rows_written=0`.


## Live public RPC inventory and caller classification — 2026-12-09

Read-only source query: `pg_proc` joined to `pg_namespace`, restricted to `public`, ordinary functions (`prokind = 'f'`), and excluding trigger-returning functions (`pg_get_function_result(...) NOT IN ('trigger','event_trigger')`). Result: **156 distinct RPC-callable function names** and **159 overloads**. The broader query without the trigger-return filter returns 257 public functions; 101 are trigger-returning helpers and are not listed as PostgREST RPC endpoints.

Classification is based on literal callsites in current frontend source and local `supabase/functions/` source:
- **Frontend** lists the source file(s) containing a direct RPC call.
- **Edge Function** lists the local function slug(s) containing a direct RPC call.
- **Unused** means no direct literal caller was found in scanned frontend or local Edge Function source. It does not mean the function is unused by triggers, other SQL functions, external clients, or dynamically constructed callers.
- No function body was executed. No Vault secret values were selected or read.

| RPC name | Overloads / identity arguments | Caller classification |
|---|---|---|
| `add_declaration_checklist_item` | 1 — `p_declaration_id uuid, p_item_label text, p_sort_order integer` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx` |
| `advance_case_stage` | 1 — `p_case_id uuid, p_target_status case_status, p_notes text` | Edge Function: `ai-operator` |
| `advance_declaration_to_exit_stage` | 1 — `p_declaration_id uuid, p_remaining_items text[]` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx` |
| `ai_find_knowledge` | 1 — `search_text text, org_id uuid, max_rows integer` | Edge Function: `ai-core` |
| `ai_operator_transition_command` | 1 — `p_command_id uuid, p_status text, p_confirmation_at timestamp with time zone, p_final_confirmation_at timestamp with time zone, p_result jsonb, p_error_message text, p_before_data jsonb, p_after_data jsonb, p_executed_by uuid, p_executed_at timestamp with time zone` | Edge Function: `ai-operator` |
| `approve_finance_expense` | 1 — `p_expense_id uuid, p_approve boolean, p_rejection_reason text` | Frontend: `src/features/finance/ShipmentCostsPanel.tsx`, `src/pages/FinancePage.tsx` |
| `archive_finance_invoice` | 1 — `p_invoice_id uuid, p_reason text` | Frontend: `src/pages/FinancePage.tsx` |
| `archive_finance_shipment_cost` | 1 — `p_cost_id uuid, p_reason text` | Frontend: `src/features/finance/ShipmentCostsPanel.tsx`, `src/pages/FinancePage.tsx` |
| `assert_registration_order_totals` | 1 — `p_registration_order_id uuid` | Unused (no direct source caller found) |
| `attach_registration_order` | 1 — `p_case_id uuid, p_order_number text, p_order_date date, p_status text, p_tariff_code text, p_quantity numeric, p_quantity_unit text, p_value_amount numeric, p_currency currency_code, p_notes text` | Frontend: `src/pages/DashboardPage.tsx`, `src/pages/OperationsPage.tsx` |
| `calculate_case_valuation` | 1 — `p_case_id uuid, p_customs_fx_rate_irr numeric, p_import_duty_rate numeric, p_vat_rate numeric` | Frontend: `src/pages/DashboardPage.tsx`, `src/pages/OperationsPage.tsx` |
| `chat_add_member` | 1 — `p_conversation_id uuid, p_user_id uuid, p_role text` | Frontend: `src/features/chat/api.ts` |
| `chat_can_manage` | 1 — `p_conversation_id uuid` | Unused (no direct source caller found) |
| `chat_clear_focus` | 1 — `` | Frontend: `src/features/chat/api.ts` |
| `chat_connection_allowed_for_conversation` | 1 — `p_conversation_id uuid, p_organization_id uuid` | Unused (no direct source caller found) |
| `chat_conversation_list` | 1 — `p_limit integer` | Frontend: `src/features/chat/api.ts` |
| `chat_create_conversation` | 1 — `p_type text, p_title text, p_related_type text, p_related_id uuid, p_shared_with_organization_id uuid, p_org_connection_id uuid, p_direct_user_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_delete_message_for_all` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_delete_message_for_me` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_edit_message` | 1 — `p_message_id uuid, p_body text` | Frontend: `src/features/chat/api.ts` |
| `chat_first_unread` | 1 — `p_conversation_id uuid` | Unused (no direct source caller found) |
| `chat_forward_message` | 1 — `p_message_id uuid, p_target_conversation_id uuid, p_client_uuid uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_hierarchy_list` | 1 — `p_limit integer` | Frontend: `src/features/chat/api.ts` |
| `chat_insert_message` | 1 — `p_conversation_id uuid, p_client_uuid uuid, p_message_type text, p_body text, p_reply_to_message_id uuid, p_forwarded_from_message_id uuid, p_thread_root_message_id uuid` | Unused (no direct source caller found) |
| `chat_list_messages` | 1 — `p_conversation_id uuid, p_before_created_at timestamp with time zone, p_before_id uuid, p_limit integer` | Frontend: `src/features/chat/api.ts` |
| `chat_list_org_connections` | 1 — `` | Frontend: `src/features/chat/api.ts` |
| `chat_mark_delivered` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_mark_focus` | 1 — `p_conversation_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_mark_played` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_mark_read` | 1 — `p_conversation_id uuid, p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_normalize_text` | 1 — `p_text text` | Unused (no direct source caller found) |
| `chat_register_attachment` | 1 — `p_conversation_id uuid, p_message_id uuid, p_storage_path text, p_original_name text, p_mime_type text, p_size_bytes bigint, p_duration_seconds numeric, p_waveform jsonb, p_thumbnail_path text` | Frontend: `src/features/chat/api.ts` |
| `chat_search` | 1 — `p_query text, p_conversation_id uuid, p_limit integer` | Frontend: `src/features/chat/api.ts` |
| `chat_set_message_mentions` | 1 — `p_message_id uuid, p_user_ids uuid[]` | Frontend: `src/features/chat/api.ts` |
| `chat_share_shipment_update` | 1 — `p_conversation_id uuid, p_shipment_id uuid, p_status text, p_note text` | Frontend: `src/features/chat/api.ts` |
| `chat_storage_path_allowed` | 1 — `p_name text, p_quarantine boolean` | Unused (no direct source caller found) |
| `chat_sync_shipment_hierarchy` | 1 — `` | Unused (no direct source caller found) |
| `chat_toggle_pin` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_toggle_reaction` | 1 — `p_message_id uuid, p_emoji text` | Frontend: `src/features/chat/api.ts` |
| `chat_toggle_star` | 1 — `p_message_id uuid` | Frontend: `src/features/chat/api.ts` |
| `chat_unread_count` | 1 — `p_conversation_id uuid` | Unused (no direct source caller found) |
| `chat_user_is_member` | 1 — `p_conversation_id uuid, p_user_id uuid` | Unused (no direct source caller found) |
| `claim_chat_notification_outbox` | 1 — `p_limit integer` | Edge Function: `send-chat-push` |
| `claim_customs_daily_digest` | 1 — `p_organization_id uuid, p_user_id uuid, p_local_date date` | Edge Function: `send-reminders` |
| `claim_file_scans` | 1 — `p_limit integer` | Unused (no direct source caller found) |
| `claim_knowledge_ocr_pages` | 1 — `p_source_id uuid, p_limit integer` | Unused (no direct source caller found) |
| `claim_messenger_transfer_jobs` | 1 — `p_limit integer` | Unused (no direct source caller found) |
| `claim_reminder_deliveries` | 1 — `p_limit integer` | Edge Function: `send-reminders` |
| `complete_case_duties` | 1 — `p_case_id uuid, p_total_payable_irr numeric, p_payment_reference text` | Frontend: `src/pages/DutiesCalculationPage.tsx` |
| `complete_case_exit` | 1 — `p_case_id uuid, p_exit_permit_no text, p_exit_date timestamp with time zone, p_payment_reference text` | Unused (no direct source caller found) |
| `complete_case_valuation` | 2 — `p_case_id uuid, p_customs_value_irr numeric, p_import_duty_irr numeric, p_vat_irr numeric, p_total_payable_irr numeric, p_notes text ; p_case_id uuid, p_customs_value_irr numeric, p_import_duty_rate numeric, p_import_duty_irr numeric, p_vat_irr numeric, p_total_payable_irr numeric` | Frontend: `src/pages/ValuationPage.tsx` |
| `complete_customs_declaration_exit` | 1 — `p_declaration_id uuid, p_sata_code text` | Frontend: `src/pages/ExitPage.tsx` |
| `complete_customs_declaration_workflow` | 1 — `p_workflow_id uuid, p_notes text` | Frontend: `src/components/CustomsDeclarationWorkflow.tsx` |
| `complete_operational_reminder` | 1 — `p_reminder_id uuid, p_next_due_at timestamp with time zone` | Frontend: `src/features/reminders/RemindersPage.tsx` |
| `copy_file_manager_folder` | 1 — `p_source_folder_id uuid, p_target_parent_id uuid, p_new_display_name text` | Frontend: `src/pages/FileManagerPage.tsx` |
| `create_case_workflow` | 1 — `p_client_name text, p_registration_order_no text` | Frontend: `src/pages/DashboardPage.tsx`, `src/pages/OperationsPage.tsx`, `src/pages/ShipmentFirstPage.tsx` |
| `create_client_workflow` | 1 — `p_name text, p_national_id text` | Unused (no direct source caller found) |
| `create_customs_accounting_voucher` | 1 — `p_case_id uuid, p_company_name text, p_cargo_type text, p_tonnage numeric, p_unit_count numeric, p_unit_type text, p_cargo_entry_date date, p_kottaj_number text, p_permit_issue_date date` | Frontend: `src/pages/CustomsAccountingVoucherPage.tsx`; Edge Function: `ai-operator` |
| `create_finance_expense` | 1 — `p_shipment_id uuid, p_client_id uuid, p_category_id uuid, p_description text, p_amount numeric, p_currency text, p_exchange_rate numeric, p_paid_by text, p_notes text, p_receipt_file_url text` | Frontend: `src/pages/FinancePage.tsx` |
| `create_finance_shipment_cost` | 1 — `p_shipment_id uuid, p_client_id uuid, p_cost_type text, p_category_id uuid, p_cost_category text, p_description text, p_amount numeric, p_currency text, p_exchange_rate numeric, p_payment_date date, p_paid_by text, p_receipt_files jsonb, p_notes text` | Frontend: `src/features/finance/ShipmentCostsPanel.tsx` |
| `create_operational_reminder` | 3 — `p_payload jsonb ; p_title text, p_description text, p_due_at timestamp with time zone, p_priority text, p_case_id uuid, p_shipment_id uuid ; p_title text, p_description text, p_due_at timestamp with time zone, p_priority text, p_case_id uuid, p_shipment_id uuid, p_due_precision text` | Frontend: `src/features/reminders/AddReminderButton.tsx`, `src/pages/ControlCenterPage.tsx`; Edge Function: `ai-operator` |
| `create_tenant_account` | 1 — `org_name text, user_full_name text` | Unused (no direct source caller found) |
| `customs_workflow_has_amount` | 1 — `p_value text` | Unused (no direct source caller found) |
| `customs_workflow_jalali_date_key` | 1 — `p_value text` | Unused (no direct source caller found) |
| `customs_workflow_jalali_leap_code` | 1 — `p_year integer` | Unused (no direct source caller found) |
| `customs_workflow_jsonb_conflicts` | 1 — `p_current jsonb, p_base jsonb, p_patch jsonb, p_prefix text` | Unused (no direct source caller found) |
| `customs_workflow_jsonb_merge` | 1 — `p_current jsonb, p_patch jsonb` | Unused (no direct source caller found) |
| `customs_workflow_jsonb_undo` | 1 — `p_current jsonb, p_before jsonb, p_after jsonb` | Unused (no direct source caller found) |
| `customs_workflow_readiness_issues` | 1 — `p_customs_path text, p_evaluation jsonb, p_expertise jsonb, p_cashier jsonb, p_loading_permit jsonb, p_exit jsonb, p_port jsonb` | Unused (no direct source caller found) |
| `delete_case_safely` | 1 — `p_case_id uuid` | Frontend: `src/pages/CaseDeletePage.tsx`, `src/pages/CaseOperationsPage.tsx`; Edge Function: `ai-operator` |
| `delete_case_workflow` | 1 — `p_case_id uuid` | Frontend: `src/pages/OperationsPage.tsx` |
| `delete_client_workflow` | 1 — `p_client_id uuid` | Unused (no direct source caller found) |
| `delete_shipment_workflow` | 1 — `p_shipment_id uuid` | Frontend: `src/pages/MaritimePage.tsx` |
| `enqueue_knowledge_page_audit` | 1 — `p_source_id uuid, p_pages jsonb` | Unused (no direct source caller found) |
| `enqueue_knowledge_source_pages` | 1 — `p_source_id uuid, p_total_pages integer` | Unused (no direct source caller found) |
| `ensure_client_file_manager_folder` | 1 — `p_client_id uuid` | Unused (no direct source caller found) |
| `ensure_shipment_file_manager_folders` | 1 — `p_shipment_id uuid` | Unused (no direct source caller found) |
| `finance_organization_summary` | 1 — `` | Frontend: `src/pages/FinancePage.tsx` |
| `finance_shipment_cost_summary` | 1 — `p_shipment_id uuid` | Unused (no direct source caller found) |
| `finance_shipment_position` | 1 — `p_shipment_id uuid` | Frontend: `src/pages/FinancePage.tsx` |
| `finish_customs_daily_digest` | 1 — `p_organization_id uuid, p_user_id uuid, p_local_date date, p_sent_devices integer, p_failed_devices integer, p_error text` | Edge Function: `send-reminders` |
| `finish_knowledge_ocr_worker_if_idle` | 1 — `p_source_id uuid` | Unused (no direct source caller found) |
| `finish_reminder_delivery` | 1 — `p_reminder_id uuid, p_user_id uuid, p_fire_at timestamp with time zone, p_status text, p_error text, p_retry_at timestamp with time zone` | Edge Function: `send-reminders` |
| `get_case_completion_readiness` | 1 — `p_case_id uuid` | Frontend: `src/pages/CaseOperationsPage.tsx` |
| `get_control_center_shipments` | 1 — `` | Frontend: `src/pages/ControlCenterPage.tsx`, `src/pages/ShipmentCaseLinkPage.tsx`; Edge Function: `ai-operator` |
| `get_customs_os_integrity_report` | 1 — `` | Unused (no direct source caller found) |
| `get_knowledge_page_quality` | 1 — `p_source_id uuid, p_from_page integer, p_to_page integer` | Unused (no direct source caller found) |
| `get_push_vapid_public_key` | 1 — `` | Frontend: `src/features/chat/push.ts` |
| `get_reminder_vapid_public_key` | 1 — `` | Frontend: `src/features/reminders/push.ts` |
| `initialize_declaration_checklist` | 1 — `p_declaration_id uuid` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx`, `src/pages/DeclarationRegistrationPage.tsx` |
| `internal_get_reminder_secret` | 1 — `p_name text` | Edge Function: `messenger-gateway`, `scan-chat-file`, `send-chat-push`, `send-reminders` |
| `is_org_member` | 1 — `p_organization_id uuid` | Unused (no direct source caller found) |
| `knowledge_storage_org_id` | 1 — `name text` | Unused (no direct source caller found) |
| `link_shipment_to_case` | 1 — `p_shipment_id uuid, p_case_id uuid` | Frontend: `src/pages/ShipmentCaseLinkPage.tsx`, `src/pages/ShipmentFirstPage.tsx` |
| `list_my_auth_sessions` | 1 — `` | Frontend: `src/components/SessionManagementPanel.tsx` |
| `match_knowledge_chunks` | 1 — `query_embedding vector, match_count integer` | Unused (no direct source caller found) |
| `messenger_claim_daily_report` | 1 — `p_organization_id uuid, p_messenger_chat_id uuid, p_connection_id uuid, p_report_date date` | Edge Function: `messenger-gateway` |
| `messenger_claim_delivery_outbox` | 1 — `p_limit integer` | Edge Function: `messenger-gateway` |
| `messenger_report_snapshot` | 1 — `p_organization_id uuid, p_timezone text` | Edge Function: `messenger-gateway` |
| `messenger_vault_create_secret` | 1 — `p_secret text, p_name text, p_description text` | Edge Function: `messenger-gateway` |
| `messenger_vault_get_secrets` | 1 — `p_secret_ids uuid[]` | Edge Function: `messenger-gateway` |
| `messenger_vault_update_secret` | 1 — `p_secret_id uuid, p_secret text, p_name text, p_description text` | Unused (no direct source caller found) |
| `normalize_digits` | 1 — `input_text text` | Unused (no direct source caller found) |
| `normalize_weight_to_kg` | 1 — `value numeric, unit text` | Unused (no direct source caller found) |
| `orgs_are_connected` | 1 — `p_left uuid, p_right uuid` | Unused (no direct source caller found) |
| `owner_archive_document` | 1 — `p_document_id uuid, p_reason text` | Edge Function: `owner-console` |
| `owner_console_guard` | 1 — `` | Unused (no direct source caller found) |
| `owner_delete_case` | 1 — `p_case_id uuid, p_reason text, p_confirmation text` | Edge Function: `owner-console` |
| `owner_insert_profile` | 1 — `p_user_id uuid, p_role user_role, p_client_id uuid, p_full_name text, p_phone text` | Edge Function: `ai-operator`, `owner-console` |
| `owner_manage_profile` | 1 — `p_user_id uuid, p_role user_role, p_client_id uuid, p_full_name text, p_phone text, p_is_active boolean, p_reason text` | Edge Function: `owner-console` |
| `owner_override_case_status` | 1 — `p_case_id uuid, p_new_status case_status, p_reason text` | Edge Function: `owner-console` |
| `owner_update_profile` | 1 — `p_user_id uuid, p_role user_role, p_client_id uuid, p_full_name text, p_phone text, p_is_active boolean` | Edge Function: `ai-operator` |
| `owner_void_customs_voucher_line` | 1 — `p_line_id uuid, p_reason text, p_confirmation text` | Edge Function: `owner-console` |
| `patch_customs_declaration_workflow_activity` | 1 — `p_workflow_id uuid, p_activity text, p_patch jsonb, p_base_state jsonb, p_expected_current_stage text` | Frontend: `src/components/CustomsDeclarationWorkflow.tsx` |
| `record_customs_operation_learning` | 1 — `p_declaration_id uuid` | Unused (no direct source caller found) |
| `record_petty_cash_entry` | 1 — `p_user_id uuid, p_amount numeric, p_direction text, p_related_expense_id uuid, p_description text` | Frontend: `src/pages/FinancePage.tsx` |
| `refresh_case_display_name` | 1 — `p_case_id uuid` | Unused (no direct source caller found) |
| `register_declaration_workflow` | 1 — `p_case_id uuid, p_kottaj_number text, p_declaration_date timestamp with time zone, p_customs_office_id uuid, p_customs_path text, p_assessed_value_irr numeric, p_total_duties_irr numeric` | Frontend: `src/pages/DashboardPage.tsx`, `src/pages/DeclarationChecklistPage.tsx`, `src/pages/OperationsPage.tsx` |
| `register_shipment_declaration` | 1 — `p_shipment_id uuid, p_kottaj_number text, p_declaration_date timestamp with time zone, p_customs_path text, p_payment_reference text, p_total_duties_irr numeric, p_case_id uuid` | Frontend: `src/pages/DeclarationRegistrationPage.tsx`; Edge Function: `ai-operator` |
| `register_shipment_workflow` | 1 — `p_case_id uuid, p_shipping_line text, p_bill_of_lading_no text, p_bill_of_lading_year smallint, p_vessel_name text, p_gross_weight_kg numeric, p_transport_mode transport_mode` | Frontend: `src/pages/DashboardPage.tsx` |
| `registration_order_id_for_shipment` | 1 — `p_shipment_id uuid` | Unused (no direct source caller found) |
| `reminder_can_manage` | 1 — `p_reminder_id uuid` | Unused (no direct source caller found) |
| `reminder_entity_is_visible` | 1 — `p_organization_id uuid, p_entity_type text, p_entity_id uuid` | Unused (no direct source caller found) |
| `restore_finance_invoice` | 1 — `p_invoice_id uuid` | Frontend: `src/pages/FinancePage.tsx` |
| `restore_finance_shipment_cost` | 1 — `p_cost_id uuid` | Frontend: `src/pages/FinancePage.tsx` |
| `rollback_customs_declaration_workflow` | 1 — `p_workflow_id uuid` | Frontend: `src/components/CustomsDeclarationWorkflow.tsx` |
| `save_customs_accounting_voucher` | 1 — `p_voucher_id uuid, p_company_name text, p_cargo_type text, p_tonnage numeric, p_unit_count numeric, p_unit_type text, p_cargo_entry_date date, p_kottaj_number text, p_permit_issue_date date, p_lines jsonb` | Frontend: `src/pages/CustomsAccountingVoucherPage.tsx`; Edge Function: `ai-operator` |
| `search_file_manager` | 1 — `p_query text, p_limit integer` | Frontend: `src/pages/FileManagerPage.tsx` |
| `search_knowledge_chunks` | 1 — `query_text text, match_count integer` | Unused (no direct source caller found) |
| `search_knowledge_keyword` | 1 — `search_text text, match_count integer` | Unused (no direct source caller found) |
| `search_knowledge_semantic` | 1 — `query_embedding vector, match_count integer, match_threshold real` | Edge Function: `ai-core` |
| `set_case_valuation` | 1 — `p_case_id uuid, p_customs_value_irr numeric, p_import_duty_irr numeric, p_vat_irr numeric, p_total_payable_irr numeric, p_customs_fx_rate_irr numeric, p_import_duty_rate numeric` | Unused (no direct source caller found) |
| `set_declaration_checklist_item_active` | 1 — `p_item_id uuid, p_active boolean` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx` |
| `set_declaration_checklist_note` | 1 — `p_item_id uuid, p_note text` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx` |
| `set_declaration_file` | 1 — `p_declaration_id uuid, p_storage_path text, p_file_name text` | Frontend: `src/pages/DeclarationRegistrationPage.tsx` |
| `set_shipment_ship_pass` | 1 — `p_shipment_id uuid, p_passed boolean` | Frontend: `src/pages/ShipmentFirstPage.tsx` |
| `set_shipment_tracking_status` | 1 — `p_shipment_id uuid, p_status text, p_location text, p_event_time timestamp with time zone, p_time_type text, p_notes text, p_source text` | Frontend: `src/components/MaritimeTab.tsx`, `src/pages/MaritimePage.tsx`, `src/pages/ShipmentFirstPage.tsx` |
| `start_chat_voice_call` | 1 — `p_organization_id uuid, p_conversation_id uuid, p_callee_id uuid` | Frontend: `src/features/chat/voiceCall.ts` |
| `store_reminder_vapid_keys` | 1 — `p_public text, p_private text` | Edge Function: `send-reminders` |
| `submit_epl_workflow` | 1 — `p_case_id uuid, p_declaration_date timestamp with time zone, p_customs_office_id uuid` | Unused (no direct source caller found) |
| `submit_finance_shipment_cost` | 1 — `p_cost_id uuid` | Frontend: `src/features/finance/ShipmentCostsPanel.tsx` |
| `suggest_case_permit_rules` | 1 — `p_case_id uuid` | Unused (no direct source caller found) |
| `sync_case_alert_reminders` | 1 — `p_case_id uuid` | Unused (no direct source caller found) |
| `update_case_operational_data` | 1 — `p_case_id uuid, p_vessel_type text, p_unloading_date date, p_warehouse_receipt_no text, p_warehouse_receipt_date date, p_release_status text, p_cargo_count numeric, p_cargo_count_unit text, p_cargo_description text, p_origin_country_code text, p_transaction_country_code text, p_delivery_term text, p_invoice_amount numeric, p_invoice_currency currency_code, p_net_weight_kg numeric, p_gross_weight_kg numeric, p_insurance_amount_irr numeric, p_tariff_code text, p_import_duty_rate numeric` | Frontend: `src/pages/DashboardPage.tsx`, `src/pages/OperationsPage.tsx` |
| `update_declaration_checklist_item` | 1 — `p_item_id uuid, p_completed boolean` | Frontend: `src/pages/DeclarationOperationsChecklistPage.tsx`, `src/pages/ExitPage.tsx` |
| `update_finance_draft_invoice` | 1 — `p_invoice_id uuid, p_due_date date, p_discount_amount numeric, p_payment_terms text, p_public_note text, p_internal_note text` | Frontend: `src/pages/FinancePage.tsx` |
| `update_finance_expense` | 1 — `p_cost_id uuid, p_category_id uuid, p_description text, p_amount numeric, p_currency text, p_exchange_rate numeric, p_paid_by text, p_notes text` | Frontend: `src/pages/FinancePage.tsx` |
| `update_shipment_maritime_data` | 1 — `p_case_id uuid, p_shipping_line text, p_bill_of_lading_no text, p_bill_of_lading_year smallint, p_vessel_name text, p_vessel_imo text, p_vessel_flag_code text, p_voyage_no text, p_origin_port text, p_destination_port text, p_cargo_count numeric, p_cargo_count_unit text, p_net_weight_kg numeric, p_gross_weight_kg numeric, p_tally_no text, p_release_invoice_no text, p_release_invoice_date date, p_release_status text, p_electronic_release_no text, p_client_id uuid` | Frontend: `src/components/MaritimeTab.tsx`, `src/pages/MaritimePage.tsx`, `src/pages/OperationsPage.tsx`; Edge Function: `ai-operator` |
| `upsert_case_exit_operation` | 1 — `p_case_id uuid, p_exit_status text, p_exit_permit_no text, p_exit_permit_date date, p_exit_authorized_at timestamp with time zone, p_exit_at timestamp with time zone, p_vehicle_plate text, p_driver_name text, p_driver_national_id text, p_notes text` | Edge Function: `ai-operator` |
| `upsert_push_subscription` | 1 — `p_endpoint text, p_p256dh text, p_auth text, p_user_agent text, p_platform text` | Frontend: `src/features/chat/push.ts`, `src/features/reminders/push.ts` |
| `user_client_id` | 1 — `` | Unused (no direct source caller found) |
| `user_is_org_manager` | 1 — `p_organization_id uuid` | Unused (no direct source caller found) |
| `user_org_id` | 1 — `` | Unused (no direct source caller found) |
| `user_role` | 1 — `` | Unused (no direct source caller found) |
| `validate_shipment_documents` | 1 — `p_shipment_id uuid` | Unused (no direct source caller found) |
| `void_customs_voucher_line` | 1 — `p_line_id uuid, p_reason text` | Frontend: `src/pages/CustomsAccountingVoucherPage.tsx`; Edge Function: `ai-operator` |

### Caller inventory totals

- Live RPC names: **156**.
- Direct frontend RPC names: **76** (static scan snapshot: 2026-12-06).
- Direct Edge Function RPC names: **32** across `ai-core`, `ai-operator`, `messenger-gateway`, `owner-console`, `scan-chat-file`, `send-chat-push`, and `send-reminders`.
- Direct callers can overlap between frontend and Edge Functions; names above show both when applicable.
- Before removing a function classified as unused, inspect its PostgreSQL dependencies, trigger bindings, grants, external callers, and dynamically constructed RPC invocations.
