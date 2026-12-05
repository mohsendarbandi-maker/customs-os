# D1 operational data integration — execution record

Date: 2026-12-05
Branch: `fix/d1-operational-data-integration`
Base: `main`

## Current verified state

- Production host detection explicitly includes `darbandicommercial.ir`, `www.darbandicommercial.ir`, `mobile.darbandicommercial.ir`, `chat.darbandicommercial.ir`, and `reminders.darbandicommercial.ir` in `isCloudflareD1AuthHost()`.
- D1 API clients exist for shipments, clients, and file-manager data.
- `ShipmentFirstPage` uses `GET /api/shipments/bootstrap` on D1 hosts for its initial operational data.
- `ShipmentShowcasePage` uses `GET /api/shipments` and `GET /api/reminders` on D1 hosts.
- `ClientRegistryPage` uses `cloudflareClientsApi` (D1 API).
- `FileManagerPage` uses D1 folder/file/search APIs on D1 hosts.
- Supabase logs observed in the preceding investigation contain permission-denied / 401 failures on several legacy tables, including `shipments`, `clients`, `cases`, `profiles`, `operational_reminders`, `file_manager_shipment_reports`, `vessels`, and `shipment_documents`. These logs prove that some code paths still call Supabase directly; they do not prove that every listed screen is failing through the same call site.
- The active Worker deployment contains the current main commit identifier; there is no verified evidence that the Worker itself is stale.

## Concrete integration gap found

In `FileManagerPage.archiveFiles()`, the D1 path uploads via `uploadCloudflareFileManagerFile()`, while the legacy Supabase path performs a follow-up Supabase lookup/update. The current conditional correctly skips that Supabase follow-up for D1. However, the D1 upload path and the D1 folder/file list must be verified against the live Worker response and real authenticated session before claiming end-to-end success.

The shipment creation page still contains Supabase-only operations outside its initial D1 bootstrap path (for example, vessel creation and parts of the save workflow). Those must be mapped to Worker endpoints before the D1 migration can be considered complete. Do not solve this by granting broad `anon` access to Supabase tables.

## Required acceptance tests before release

1. On `mobile.darbandicommercial.ir`, authenticate and verify `/api/auth/session` returns the active organization profile.
2. Verify `/api/shipments/bootstrap` returns clients, shipments, vessels, shipping lines, registration orders, cases, and customs offices for that organization.
3. Verify `/api/shipments?limit=200` returns the same organization's shipments and that the showcase renders them.
4. Verify `/api/clients?limit=100` returns the owner/company list and that client selection works in shipment creation.
5. Verify `/api/file-manager/folders` and `/api/file-manager/files?folder_id=...` return the expected folder/file rows; test preview and download through the D1 endpoints.
6. Verify no protected operational screen makes a direct Supabase REST request in D1 mode. Capture browser network logs and confirm there are no 401/42501 permission errors.
7. Repeat on desktop production host and verify no regression.
8. Verify read/write isolation by organization and role; do not broaden public table grants.
9. Confirm no duplicate uploads, no deletion of source records, and no new Supabase Storage growth.

## Release status

- Code fix: NOT COMPLETE.
- Browser/runtime verification: NOT RUN.
- D1 API end-to-end verification: NOT RUN.
- Production deployment: NOT APPROVED and NOT PERFORMED.
- Data/schema mutation: NONE.

This record intentionally does not label the integration complete. A draft PR must not be merged until the acceptance tests above pass.

## Code change now committed on this branch

- Updated `src/lib/recoveryHost.ts` to recognize the exact production Worker origin `customs.mohsen-darbandi.workers.dev` as a D1-authenticated app host. The Worker code itself uses this exact origin as its canonical production Worker URL, but the frontend D1-host allowlist previously omitted it.
- This omission caused pages with host-conditional data loading (notably the shipment showcase and shipment creation bootstrap) to select their legacy Supabase/PostgREST path when opened on the production `workers.dev` origin. The observed Postgres permission-denied logs are consistent with that fallback.
- Client Registry already calls the D1 API unconditionally; on a host without the D1 auth flow this can also fail because the required HttpOnly D1 session is not established.
- This is a concrete routing fix, but it does not yet prove the user's current browser is on that origin or that the installed PWA has fetched the new bundle. The custom production domains were already in the allowlist. Therefore runtime verification on the exact address used by the user remains required.

## Build

- GitHub Actions build for commit `5cb734728257a2a5c84ddd5e70136f6aef018e5e` was started; result must be checked before release.

- Updated `ShipmentShowcasePage` so shipment cards are committed to the UI as soon as the shipment endpoint succeeds; a failure in the separate reminders request now produces a warning instead of suppressing the entire shipment list. The legacy Supabase path uses the same independent-result behavior.
- The first CI run for the host-detection commit was cancelled after the PR head advanced. No successful CI result is available yet for the latest branch head.
