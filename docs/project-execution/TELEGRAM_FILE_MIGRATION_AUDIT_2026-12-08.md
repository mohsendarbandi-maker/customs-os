# Telegram file migration — live audit (2026-12-08)

## Target

Store file binaries in the existing Telegram archive, keep searchable metadata and relationships in Cloudflare D1, and remove Supabase Storage dependency only after independent download verification. Do not introduce paid R2 storage.

## Live inventory

Supabase Storage currently reports 170 objects across four buckets, approximately 285.7 MiB:

| Bucket | Objects | Bytes (approx.) |
| --- | ---: | ---: |
| `customs_documents` | 74 | 144,089,460 |
| `chat-files` | 64 | 72,820,601 |
| `customs-knowledge` | 31 | 65,907,594 |
| `finance-receipts` | 1 | 2,819,033 |

There are 173 `file_manager_files` rows. 115 already have Telegram-backed file assets. 58 rows carry the legacy Supabase marker; 52 of those are already soft-archived. The active unarchived subset is small and must be reconciled against actual Storage objects before any upload.

A join against `storage.objects` found 57 legacy-marked file-manager rows in `customs_documents`, totalling about 91.1 MB. This is not the same as the number of active migration candidates: the majority are already soft-archived. A stricter active-only check found six candidates, one missing object and one size mismatch. Only four should be eligible after those integrity exceptions are resolved or quarantined.

Knowledge base: 31 sources have Storage paths; 30 already report Telegram archive status `sent`; one remains pending. Do not upload the 30 again.

Chat attachments: 52 records exist in `chat_attachments`; their Storage bucket is `chat-files`. They are not covered by the current legacy file-manager processor.
Finance: one object exists in `finance-receipts`; it is not covered by the current legacy file-manager processor.

## Changes staged in this branch

- The legacy file-manager processor no longer depends on a `shipment_documents.telegram_archive_requested` join to discover work. It scans eligible active file-manager rows directly.
- It explicitly limits this processor to the verified `customs_documents` source bucket. Other buckets are not silently read from the wrong location.
- A cron migration schedules the same authenticated Edge Function with an organization-scoped queue query.
- The processor keeps content-hash idempotency and source-object preservation. It does not delete Supabase objects.

## Required next phases

1. Deploy the reviewed Edge Function and apply the scheduler migration only after CI passes.
2. Run a dry inventory for all active legacy rows and reconcile missing objects / size mismatches.
3. Archive the eligible `customs_documents` records in small batches; verify Telegram file retrieval and SHA-256 before changing canonical metadata.
4. Implement a separate `chat-files` attachment migration that updates the chat attachment read path to Telegram-backed D1 file assets.
5. Implement a separate `finance-receipts` migration and verify financial document access and permissions.
6. Verify all `customs-knowledge` Telegram links and preserve knowledge extraction text/chunks in D1.
7. Test downloads through the production Worker using only D1 + Telegram credentials, with Supabase unavailable.
8. Only after a signed-off reconciliation report may old Supabase objects be deleted. No deletion is part of this branch.

## Safety gates

- No bulk deletion.
- No R2 bucket creation or paid storage.
- No secret values in GitHub or source code.
- Telegram Bot API's 20 MiB getFile/download ceiling is enforced; larger files require an explicitly tested alternative, not a bypass.
- Failed, missing, or size-mismatched sources remain untouched and are reported for manual reconciliation.
- This branch does not deploy to Production or disable Supabase.
