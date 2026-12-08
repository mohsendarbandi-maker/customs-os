# Supabase → D1 Crosswalk

Snapshot: repository code-reference scan artifact from PR #341 workflow run `47670345863` (2026-12-06); live Production D1 `sqlite_master` table-name query (read-only, 2026-12-08).

## Scope and evidence

- This document maps all **64 literal table names** and **76 literal RPC names** found by the repository static scanner. It is not the full live Supabase RPC inventory: the live public schema has 159 functions. The authoritative full function-name file is still awaited; no missing RPC names are guessed.
- D1 existence is based on the live D1 table-name query. Migration names are based on the 17 checked-in files under `supabase/migrations-cloudflare/` on main and only count migrations containing a `CREATE TABLE` for that name.
- A Worker route means the route family exists in `worker/index.ts`. It does not claim one-to-one semantic parity for all legacy queries or RPCs. Where the route is partial or uncertain, that is stated.
- Caller file and line references for all 64 table and 76 RPC identifiers are preserved in CI artifact `customs-os-read-only-runtime-inventory` (artifact ID `15995908802`). The scanner's source snapshot is from PR #341 head, not a live runtime trace.

## A. Table crosswalk

| Table | Exists in Production D1 | D1 migration creating it | Worker route / coverage |
|---|---:|---|---|
| `ai_evidence` | no | none in checked-in D1 migrations | not found |
| `case_display_context` | no | none in checked-in D1 migrations | not found |
| `case_exit_operations` | yes | 0013_case_exit_operations.sql | /api/cases/* (route exists; exact exit-operation parity unverified) |
| `cases` | yes | none in checked-in D1 migrations | /api/cases/*; /api/case-selector-data |
| `chat_attachments` | no | none in checked-in D1 migrations | not found |
| `chat_conversation_members` | yes | none in checked-in D1 migrations | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `chat_conversations` | yes | none in checked-in D1 migrations | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `chat_message_pins` | no | none in checked-in D1 migrations | not found |
| `chat_message_reactions` | no | none in checked-in D1 migrations | not found |
| `chat_message_receipts` | no | none in checked-in D1 migrations | not found |
| `chat_message_user_states` | no | none in checked-in D1 migrations | not found |
| `chat_messages` | yes | none in checked-in D1 migrations | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `chat_voice_calls` | no | none in checked-in D1 migrations | not found; no Worker-native voice signaling route |
| `clients` | yes | none in checked-in D1 migrations | /api/clients/* |
| `customs_accounting_vouchers` | yes | none in checked-in D1 migrations | not found |
| `customs_declaration_workflow` | yes | 0010_customs_declaration_workflow.sql | /api/customs-declaration-workflows/* |
| `customs_declaration_workflow_events` | yes | 0010_customs_declaration_workflow.sql | /api/customs-declaration-workflows/* |
| `customs_declarations` | yes | none in checked-in D1 migrations | /api/declarations/* (route exists; CRUD parity unverified) |
| `customs_document_extractions` | no | none in checked-in D1 migrations | not found |
| `customs_documents` | yes | none in checked-in D1 migrations | /api/file-manager/*; /api/files/* (metadata/download only; legacy parity incomplete) |
| `customs_offices` | yes | none in checked-in D1 migrations | /api/case-selector-data (reference subset; full route not verified) |
| `customs_operation_rules` | yes | 0012_customs_declaration_exit_checklists.sql | not found |
| `declaration_checklist_items` | yes | 0012_customs_declaration_exit_checklists.sql | /api/customs-declaration-workflows/* (partial) |
| `declaration_exit_checklist_items` | yes | 0012_customs_declaration_exit_checklists.sql | /api/declarations/* (partial) |
| `documents` | no | none in checked-in D1 migrations | not found |
| `file_manager_files` | yes | none in checked-in D1 migrations | /api/file-manager/* |
| `file_manager_folders` | yes | none in checked-in D1 migrations | /api/file-manager/* |
| `finance_cost_categories` | yes | none in checked-in D1 migrations | not found |
| `finance_cost_items` | yes | none in checked-in D1 migrations | not found |
| `finance_invoice_lines` | no | none in checked-in D1 migrations | not found |
| `finance_invoice_shipments` | no | none in checked-in D1 migrations | not found |
| `finance_invoices` | no | none in checked-in D1 migrations | not found |
| `finance_org_settings` | yes | none in checked-in D1 migrations | not found |
| `finance_payment_request_lines` | no | none in checked-in D1 migrations | not found |
| `finance_payment_requests` | no | none in checked-in D1 migrations | not found |
| `finance_payments` | no | none in checked-in D1 migrations | not found |
| `financial_permissions` | no | none in checked-in D1 migrations | not found |
| `financial_transactions` | yes | none in checked-in D1 migrations | not found |
| `knowledge_chunks` | no | none in checked-in D1 migrations | not found |
| `knowledge_sources` | no | none in checked-in D1 migrations | not found |
| `notification_preferences` | yes | 0020_d1_operational_modules.sql | /api/reminders/* (preference API) |
| `operational_reminders` | yes | none in checked-in D1 migrations | /api/reminders/* |
| `org_connections` | no | none in checked-in D1 migrations | not found |
| `organization_settings` | no | none in checked-in D1 migrations | not found |
| `organizations` | yes | none in checked-in D1 migrations | not found (auth profile context only) |
| `permit_rules` | no | none in checked-in D1 migrations | not found |
| `permits` | yes | none in checked-in D1 migrations | /api/cases/* (partial case/permit coverage) |
| `petty_cash_ledger` | no | none in checked-in D1 migrations | not found |
| `profiles` | yes | none in checked-in D1 migrations | /api/auth/* (profile/session resolution; full CRUD parity unverified) |
| `push_subscriptions` | no | none in checked-in D1 migrations | not found |
| `registration_orders` | yes | none in checked-in D1 migrations | /api/registration-orders/* |
| `reminder_checklist_items` | yes | 0020_d1_operational_modules.sql | /api/reminders/* |
| `shipment_customs_data` | yes | none in checked-in D1 migrations | /api/shipments/* (exact field parity unverified) |
| `shipment_document_extractions` | yes | 0022_shipment_document_extractions.sql | /api/files/*; /api/file-manager/* (extraction metadata route coverage partial) |
| `shipment_documents` | yes | none in checked-in D1 migrations | /api/files/*; /api/file-manager/* (D1 metadata; full workflow parity unverified) |
| `shipment_tracking_events` | yes | 0020_d1_operational_modules.sql | /api/maritime/tracking-events |
| `shipments` | yes | none in checked-in D1 migrations | /api/shipments/* |
| `shipping_line_contacts` | yes | 0020_d1_operational_modules.sql | /api/maritime/contacts/* |
| `shipping_lines` | yes | none in checked-in D1 migrations | /api/maritime/shipping-lines/* |
| `user_device_sessions` | no | none in checked-in D1 migrations | /api/auth/* (different D1 session schema; parity unverified) |
| `user_settings` | no | none in checked-in D1 migrations | not found |
| `vessels` | yes | none in checked-in D1 migrations | /api/maritime/vessels/*; /api/maritime/ais/sync |
| `voucher_line_items` | no | none in checked-in D1 migrations | not found |
| `voucher_line_profit` | no | none in checked-in D1 migrations | not found |

## B. RPC crosswalk (repository callsites only)

D1 has no PostgreSQL RPC objects. `D1 equivalent` below means an HTTP Worker route is present for the feature; it is not proof of exact input/output, authorization, transaction, or side-effect parity. The exact table-write set for each RPC must be extracted from its PostgreSQL definition and matched to the Worker implementation.

| RPC referenced by code | D1 equivalent / Worker route |
|---|---|
| `add_declaration_checklist_item` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `advance_declaration_to_exit_stage` | not found / exact D1 route not verified |
| `approve_finance_expense` | not found — no D1 Finance Worker route |
| `archive_finance_invoice` | not found — no D1 Finance Worker route |
| `archive_finance_shipment_cost` | not found — no D1 Finance Worker route |
| `attach_registration_order` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `calculate_case_valuation` | /api/cases/* exists; exact RPC parity unverified |
| `chat_add_member` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_clear_focus` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_conversation_list` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_create_conversation` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_delete_message_for_all` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_delete_message_for_me` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_edit_message` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_forward_message` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_hierarchy_list` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_list_messages` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_list_org_connections` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_mark_delivered` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_mark_focus` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_mark_played` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_mark_read` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_register_attachment` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_search` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_set_message_mentions` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_share_shipment_update` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_toggle_pin` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_toggle_reaction` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `chat_toggle_star` | /api/chat/v2/* exists; exact RPC parity not proven; main frontend still has Supabase callers |
| `complete_case_duties` | /api/cases/* exists; exact RPC parity unverified |
| `complete_case_valuation` | /api/cases/* exists; exact RPC parity unverified |
| `complete_customs_declaration_exit` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `complete_customs_declaration_workflow` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `complete_operational_reminder` | /api/reminders/* exists; CRUD parity exists in staged UI, full RPC parity unverified |
| `copy_file_manager_folder` | /api/file-manager/* exists; operation parity unverified |
| `create_case_workflow` | /api/cases/* exists; exact RPC parity unverified |
| `create_customs_accounting_voucher` | not found / exact D1 route not verified |
| `create_finance_expense` | not found — no D1 Finance Worker route |
| `create_finance_shipment_cost` | not found — no D1 Finance Worker route |
| `create_operational_reminder` | /api/reminders/* exists; CRUD parity exists in staged UI, full RPC parity unverified |
| `delete_case_safely` | /api/cases/* exists; exact RPC parity unverified |
| `delete_case_workflow` | /api/cases/* exists; exact RPC parity unverified |
| `delete_shipment_workflow` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `finance_organization_summary` | not found — no D1 Finance Worker route |
| `finance_shipment_position` | not found — no D1 Finance Worker route |
| `get_case_completion_readiness` | /api/cases/* exists; exact RPC parity unverified |
| `get_control_center_shipments` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `get_push_vapid_public_key` | not found — no D1 push subscription/delivery route |
| `get_reminder_vapid_public_key` | not found — no D1 push subscription/delivery route |
| `initialize_declaration_checklist` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `link_shipment_to_case` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `list_my_auth_sessions` | /api/auth/* exists; exact RPC parity unverified |
| `patch_customs_declaration_workflow_activity` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `record_petty_cash_entry` | not found — no D1 Finance Worker route |
| `register_declaration_workflow` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `register_shipment_declaration` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `register_shipment_workflow` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `restore_finance_invoice` | not found — no D1 Finance Worker route |
| `restore_finance_shipment_cost` | not found — no D1 Finance Worker route |
| `rollback_customs_declaration_workflow` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `save_customs_accounting_voucher` | not found / exact D1 route not verified |
| `search_file_manager` | /api/file-manager/* exists; operation parity unverified |
| `set_declaration_checklist_item_active` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `set_declaration_checklist_note` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `set_declaration_file` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `set_shipment_ship_pass` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `set_shipment_tracking_status` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `start_chat_voice_call` | /api/chat/v2/* exists for chat; voice signaling route not found |
| `submit_finance_shipment_cost` | not found — no D1 Finance Worker route |
| `update_case_operational_data` | /api/cases/* exists; exact RPC parity unverified |
| `update_declaration_checklist_item` | /api/customs-declaration-workflows/* and/or /api/declarations/* exist; 1:1 RPC parity unverified |
| `update_finance_draft_invoice` | not found — no D1 Finance Worker route |
| `update_finance_expense` | not found — no D1 Finance Worker route |
| `update_shipment_maritime_data` | /api/shipments/* and/or /api/registration-orders/* exist; exact RPC parity unverified |
| `upsert_push_subscription` | not found — no D1 push subscription/delivery route |
| `void_customs_voucher_line` | not found / exact D1 route not verified |

## C. Production D1 tables used by code but missing a checked-in CREATE TABLE migration

These 24 same-name tables were present in the Production D1 `sqlite_master` inventory but have no `CREATE TABLE` statement in the 17 checked-in D1 migrations. They are the candidates for one additive schema-reconciliation migration. Exact DDL is required before writing SQL:

| Table | Worker route / coverage |
|---|---|
| `cases` | /api/cases/*; /api/case-selector-data |
| `chat_conversation_members` | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `chat_conversations` | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `chat_messages` | /api/chat/v2/* (different V2 schema; legacy mapping unverified) |
| `clients` | /api/clients/* |
| `customs_accounting_vouchers` | not found |
| `customs_declarations` | /api/declarations/* (route exists; CRUD parity unverified) |
| `customs_documents` | /api/file-manager/*; /api/files/* (metadata/download only; legacy parity incomplete) |
| `customs_offices` | /api/case-selector-data (reference subset; full route not verified) |
| `file_manager_files` | /api/file-manager/* |
| `file_manager_folders` | /api/file-manager/* |
| `finance_cost_categories` | not found |
| `finance_cost_items` | not found |
| `finance_org_settings` | not found |
| `financial_transactions` | not found |
| `operational_reminders` | /api/reminders/* |
| `organizations` | not found (auth profile context only) |
| `permits` | /api/cases/* (partial case/permit coverage) |
| `profiles` | /api/auth/* (profile/session resolution; full CRUD parity unverified) |
| `registration_orders` | /api/registration-orders/* |
| `shipment_customs_data` | /api/shipments/* (exact field parity unverified) |
| `shipment_documents` | /api/files/*; /api/file-manager/* (D1 metadata; full workflow parity unverified) |
| `shipments` | /api/shipments/* |
| `shipping_lines` | /api/maritime/shipping-lines/* |
| `vessels` | /api/maritime/vessels/*; /api/maritime/ais/sync |

**Count: 24.** Proposed single migration: `0023_reconcile_production_schema.sql` in the current `supabase/migrations-cloudflare/` directory. If PR #342 relocates the D1 migration directory first, place the same migration in `migrations/cloudflare-d1/`. The migration must use `CREATE TABLE IF NOT EXISTS` and the exact definitions exported from Production D1. Do not invent columns, indexes, constraints, triggers, or foreign keys.

DDL requested from the user for these 24 tables:

`cases`, `chat_conversation_members`, `chat_conversations`, `chat_messages`, `clients`, `customs_accounting_vouchers`, `customs_declarations`, `customs_documents`, `customs_offices`, `file_manager_files`, `file_manager_folders`, `finance_cost_categories`, `finance_cost_items`, `finance_org_settings`, `financial_transactions`, `operational_reminders`, `organizations`, `profiles`, `registration_orders`, `shipment_customs_data`, `shipment_documents`, `shipments`, `shipping_lines`, `vessels`.

Also include indexes, triggers, foreign-key definitions, views, and FTS virtual-table dependencies where applicable. A table-only CREATE statement may not preserve operational behavior.

## D. Code-referenced tables absent from Production D1

These 28 identifiers were not found in the Production D1 table-name query. Some have `legacy_*` imported counterparts, but a prefixed legacy table is not an operational replacement without an explicit compatibility mapping.

| Table | Worker route / coverage |
|---|---|
| `ai_evidence` | not found |
| `case_display_context` | not found |
| `chat_attachments` | not found |
| `chat_message_pins` | not found |
| `chat_message_reactions` | not found |
| `chat_message_receipts` | not found |
| `chat_message_user_states` | not found |
| `chat_voice_calls` | not found; no Worker-native voice signaling route |
| `customs_document_extractions` | not found |
| `documents` | not found |
| `finance_invoice_lines` | not found |
| `finance_invoice_shipments` | not found |
| `finance_invoices` | not found |
| `finance_payment_request_lines` | not found |
| `finance_payment_requests` | not found |
| `finance_payments` | not found |
| `financial_permissions` | not found |
| `knowledge_chunks` | not found |
| `knowledge_sources` | not found |
| `org_connections` | not found |
| `organization_settings` | not found |
| `permit_rules` | not found |
| `petty_cash_ledger` | not found |
| `push_subscriptions` | not found |
| `user_device_sessions` | /api/auth/* (different D1 session schema; parity unverified) |
| `user_settings` | not found |
| `voucher_line_items` | not found |
| `voucher_line_profit` | not found |

## E. Supabase live facts supplied on 2026-12-08

### Cron jobs

| Job | Schedule | Worker migration target |
|---|---|---|
| send-chat-push | `* * * * *` | Every-minute dispatcher; D1 outbox + Worker Push delivery |
| send-reminders | `* * * * *` | Every-minute dispatcher; D1 reminder delivery |
| messenger-gateway delivery outbox | `* * * * *` | Every-minute dispatcher; D1 messenger outbox |
| messenger-gateway Telegram document archive | `* * * * *` | Every-minute dispatcher; idempotent Telegram archive batches |
| knowledge-memory-worker / knowledge-ocr-worker | `* * * * *` | Every-minute dispatcher; OCR queue worker |
| messenger-gateway daily report | `0 15 * * *` (18:30 Tehran) | Dedicated daily Worker Cron Trigger |
| daily report retry | `*/15 * * * *` | Every-minute dispatcher; execute retry only on 15-minute boundaries |

`scan-chat-file` has **no active pg_cron job** and must not be added as a scheduled Worker task unless a separate requirement is confirmed. Preferred Worker schedule: one `* * * * *` dispatcher for the five every-minute jobs and 15-minute retry due-check, plus one `0 15 * * *` trigger for daily report. The live Worker currently has no Cron Trigger.

### Storage buckets

All eight Supabase Storage buckets are **private**:

| Bucket | Objects | Approx. size | Limit |
|---|---:|---:|---|
| `chat-files` | 64 | 69 MB | no bucket size limit |
| `customs_documents` | 74 | 137 MB | 50 MiB |
| `customs-knowledge` | 31 | 63 MB | not provided in live facts |
| `finance-receipts` | 1 | 2.7 MB | 10 MiB |
| `case-documents` | 0 | 0 | not provided |
| `customs-documents` | 0 | 0 | not provided |
| `customs_quarantine` | 0 | 0 | 15 MiB |
| `office-documents` | 0 | 0 | not provided |

Do not infer limits for buckets where no value was supplied. Keep all source objects until each Telegram copy is downloaded and verified by SHA-256 and byte size and explicit cleanup approval is given.

### Vault / Worker Secret naming

Current Vault names supplied:

- `messenger-telegram-access-<conn>`
- `messenger-telegram-webhook-<conn>`
- `messenger-bale-access-<conn>`
- `messenger-bale-webhook-<conn>`
- `reminder_vapid_public`
- `reminder_vapid_private`
- `knowledge_ocr_worker_secret`
- existing per-job cron secrets

Keep existing VAPID public/private keys exactly as-is; do not regenerate or force client resubscription. No secret values belong in Git, logs, D1, or this document.

Worker provisioning convention for multiple connections: normalize the connection identifier to uppercase alphanumeric/underscore and map Vault reference names to Worker Secret bindings:

- `messenger-telegram-access-<conn>` → `MESSENGER_TELEGRAM_ACCESS_<CONN>`
- `messenger-telegram-webhook-<conn>` → `MESSENGER_TELEGRAM_WEBHOOK_<CONN>`
- `messenger-bale-access-<conn>` → `MESSENGER_BALE_ACCESS_<CONN>`
- `messenger-bale-webhook-<conn>` → `MESSENGER_BALE_WEBHOOK_<CONN>`

D1 `messenger_connections.secret_ref` and `webhook_secret_ref` retain the logical Vault-style reference (identifier only). Worker resolves that reference to the corresponding binding name; it never stores token material in D1. If there is exactly one connection for a platform, `TELEGRAM_BOT_TOKEN` / `BALE_BOT_TOKEN` and their webhook secret bindings may be used as the documented single-connection fallback. The per-connection form is preferred because it supports multiple organizations/connections without collisions.

### Realtime publication

Live publication tables: `chat_conversation_members`, `chat_message_reactions`, `chat_message_receipts`, `chat_messages`, `operational_reminders`, `user_device_sessions`.

Polling is suitable for reminders, message lists, reactions, receipts, and session revocation with bounded delay. Voice call signaling/typing/presence are not covered by this six-table publication list and need a Worker-native realtime design if low latency is required.

## F. Next steps (documentation plan only; no runtime changes)

2. Finish the schema crosswalk after the user supplies the complete 159-function name list and DDL/signatures for the 24 D1-existing tables without migration provenance.
3. Draft the single additive `0023_reconcile_production_schema.sql` only after DDL, indexes, triggers, constraints, and FTS details are supplied; review it offline and do not apply it to Production.
4. Port remaining frontend callers by feature, starting with Chat, Finance, declarations, files, and Messenger; require route parity tests before changing callers.
5. Port each RPC to a typed Worker handler with tenant/role authorization, transaction semantics, idempotency, and regression tests; retire a function only after all callers are removed.
6. Port the active Edge Functions and scheduled jobs to Worker modules and Cron dispatch; preserve Telegram archive idempotency and per-connection secret lookup.
7. Move webhook verification and VAPID/AI/AIS secrets to Worker Secrets, register Worker-native webhook endpoints only after code and staging validation, replace Supabase Realtime as appropriate, and run offline/D1 acceptance tests before any production cutover.

## Safety

- This document is a read-only audit and proposed plan. No production D1 schema/data, Supabase Storage object, Vault secret, pg_cron job, webhook registration, Worker secret, Worker setting, or deployment was changed.
- The live D1 query was `SELECT name FROM sqlite_master ...`; it returned `changed_db=false` and `rows_written=0`.
- The 24-table reconciliation migration is **not created** pending user-supplied DDL. The 159-function list is also pending.
