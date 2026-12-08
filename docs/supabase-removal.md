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

2. Reconcile all 159 live RPC names and signatures against the 76 code-referenced RPCs after the owner uploads the authoritative list; do not guess missing names.
3. Receive the exact D1 DDL for the 24 schema-provenance gaps, then prepare one additive `CREATE TABLE IF NOT EXISTS` migration and validate it offline.
4. Continue feature-by-feature frontend cutover, prioritizing Chat, Finance, declarations, files, and Messenger; require typed API contracts and tenant/role regression tests.
5. Port each RPC to a Worker handler with matching validation, authorization, transaction semantics, idempotency, and tests; map every SQL write target.
6. Port active Edge Functions and all seven active scheduled jobs to Worker modules and Cron dispatch. Do not schedule `scan-chat-file` unless separately requested.
7. Provision owner-supplied Worker Secrets, preserve VAPID keys, move webhook verification to Worker-native handlers, replace Supabase Realtime where required, and complete authenticated/offline acceptance before any production cutover.

### Safety record

This update is documentation only. No Supabase or D1 schema/data, Storage object, Vault secret, pg_cron job, webhook registration, Worker secret, Worker binding, Cron Trigger, or production deployment was changed. The D1 metadata query reported `changed_db=false` and `rows_written=0`.
