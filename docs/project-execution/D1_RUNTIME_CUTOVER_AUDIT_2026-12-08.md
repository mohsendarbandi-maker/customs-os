# D1 Runtime Cutover — Verified Inventory and Execution Gates
Date: 2026-12-08
Repository: `mohsendarbandi-maker/customs-os`
Target: remove all production runtime dependencies on Supabase by 2026-12-31, using Cloudflare Worker + D1 for application APIs/data and Telegram for binary file storage. No paid R2 or other paid storage.

## Executive status

**Not cut over. Supabase remains a production runtime dependency. Do not disable the Supabase project, revoke its credentials, or remove its proxy yet.**

A read-only static scan on the current main-derived revision scanned 222 source files and identified 721 recognizable Supabase callsites across 89 files:
- 64 table references
- 76 RPC references
- 6 direct Edge Function names
- 5 Edge Function wrapper names
- 4 Storage buckets
- 7 Realtime channel patterns
- 5 Auth method families
- 1 Supabase JS import
- 5 Supabase environment-variable names

The scan is deliberately conservative: dynamic/indirect calls may be missed, and it is not proof of deployed traffic. It is nevertheless decisive evidence that the frontend still has broad Supabase coupling.

## Verified D1 operational data snapshot

Read-only counts queried from the production D1 database on 2026-12-08:

| Table | Rows | Interpretation |
|---|---:|---|
| organizations | 1 | operational |
| profiles | 2 | operational |
| cases | 19 | operational |
| shipments | 22 | operational |
| registration_orders | 3 | operational |
| operational_reminders | 73 | operational |
| chat_v2_conversations | 43 | operational |
| chat_v2_messages | 197 | operational |
| chat_v2_attachments | 52 | metadata rows exist; binary/read-path parity not proven |
| file_manager_files | 166 | metadata rows exist; full binary parity not proven |
| file_assets | 151 | metadata rows exist |
| file_locations | 151 | metadata rows exist |
| legacy_chat_messages | 198 | imported legacy archive, not automatically the active chat source |
| legacy_knowledge_chunks | 721 | imported legacy archive |
| legacy_knowledge_page_extractions | 941 | imported legacy archive |
| legacy_knowledge_sources | 31 | imported legacy archive |
| message_logs | 0 | current operational table empty |
| messenger_chats | 0 | current operational table empty |
| messenger_connections | 0 | current operational table empty |
| customs_declaration_workflow_events | 9 | operational table contains data |

The prior legacy import of 2,180 rows into seven legacy tables was count-verified. That import does **not** establish semantic mapping, operational foreign-key relationships, or UI/API cutover.

## Existing Worker D1 routes confirmed in source

The current Worker has dedicated D1 route handlers for:
- authentication/session: `worker/auth-api.ts`
- shipments
- cases and case selector
- registration orders
- customs declaration workflow and declaration exit
- clients and client documents
- file-manager metadata/upload and Telegram download
- reminders
- Chat V2
- maritime read APIs and AIS sync

These are partial module cutovers. The Worker still retains the generic Supabase API proxy for `/auth`, `/rest`, `/storage`, `/realtime`, `/functions`, and `/graphql`; it also forwards messenger gateway requests to a Supabase Edge Function. Therefore the application is not independent of Supabase.

## Remaining migration domains

### 1. Data API / table access
The 64 table references must be mapped to canonical D1 tables, with explicit column/type/default/constraint parity, organization scoping, and audited read/write paths. Do not use a generic SQL passthrough that allows arbitrary table access.

### 2. RPC/business logic
The 76 RPC names must each be classified as:
- already implemented by a D1 route with equivalent validation and transaction semantics;
- to be implemented as a D1 service/transaction;
- obsolete and safely removable after callsite proof.

Critical invariants include shipment-to-case and registration-order relations, order allocation totals, customs exit atomicity, finance approval/ledger integrity, and append-only audit history.

### 3. Edge Functions
The six direct Edge Function names and five wrapper names require a per-function D1/Worker replacement or an explicit external-provider classification. AI and document extraction must be treated separately from database persistence.

### 4. Storage and binary files
Buckets currently referenced by code: `customs_documents`, `chat-files`, `customs-knowledge`, `finance-receipts`.
The current file migration PR only broadens discovery for eligible active `customs_documents` file-manager rows. It does not migrate chat attachments or finance receipts. Keep originals until every Telegram download is independently verified by byte size and SHA-256. Telegram Bot API download limit must be respected. No R2.

### 5. Realtime
The seven channel patterns must be replaced with D1-backed polling, Worker WebSocket/broadcast, or Durable Objects only where justified and free within available limits. Presence, read receipts, voice signalling, session revocation and reminder updates need explicit behavior parity tests.

### 6. Auth and identity
Five Auth method families remain in frontend code: `getSession`, `getUser`, `onAuthStateChange`, `refreshSession`, `signOut`. D1 challenge/session auth exists but the Supabase Auth SDK remains imported by the frontend and still participates in session/profile flows. A full auth cutover requires login, refresh, multi-device sessions, revocation, offline behavior, and role/tenant isolation tests.

## Mandatory gates before Supabase can be disabled

1. Static scan reports zero production Supabase imports, REST/RPC/Edge Function/Storage/Realtime/Auth callsites and zero Supabase environment variables, except explicitly documented migration-only code excluded from the production bundle.
2. Runtime network capture during complete end-to-end workflows shows no Supabase DNS/HTTP/WebSocket requests.
3. D1 schema/data parity is reconciled table-by-table, including all foreign keys and cross-module relationships.
4. Every business RPC has an equivalent tested D1 transaction or is proven obsolete.
5. Every Edge Function has an equivalent Worker implementation or documented external provider boundary.
6. All 170 inventoried Storage objects and all associated attachment/document rows are accounted for; Telegram downloads match source size and SHA-256. Missing/mismatched items are quarantined and reported.
7. All seven Realtime patterns have replacement behavior and multi-user tests.
8. Tenant isolation, role authorization, concurrency, idempotency, audit, offline queue, and recovery tests pass.
9. Production smoke tests pass with Supabase API access blocked at the Worker boundary.
10. User explicitly approves production cutover. Do not delete Supabase data or disable the project as part of this work without separate explicit approval.

## Execution order

1. Freeze a machine-readable inventory and map every callsite to a domain owner and target D1 route.
2. Complete D1 schema and relationship parity for core entities: organizations/profiles, cases, clients, registration orders, shipments, customs declarations/workflows.
3. Complete chat/realtime, reminders, file metadata/binary paths, finance, knowledge, and messenger domains as separate small PRs.
4. Replace remaining frontend Supabase SDK usage with typed same-origin Worker API clients; remove generic Supabase proxy only after no callsites remain.
5. Replace Auth and Realtime last, after all domain modules have moved.
6. Run outage-mode tests with Supabase unreachable; then request explicit production cutover approval.

## Safety / cost constraints

- No paid R2, paid database, or new paid storage dependency.
- Do not bulk-delete source objects.
- Do not change production secrets or apply production migrations from an unreviewed branch.
- Do not claim completion from table existence or row counts alone.
- Every migration must be idempotent, tenant-scoped, bounded in batch size, observable, and independently verifiable.
