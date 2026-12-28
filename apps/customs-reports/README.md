# Customs Reports source snapshot

- `index.html` is the uncompressed HTML payload extracted from uploaded Worker version 9 (`aa904ed2-0cb6-488a-abfd-a78116ec1d2c`).
- `worker.js` is the corresponding Cloudflare Worker module wrapper as uploaded with version 9.
- Production was rolled back to version 4 on 2026-12-28 (deployment `77189e4d-ccb0-42b7-8944-226088c9df63`). This snapshot is **not** the currently active production code.
- The HTML uses the existing `customs_tracker_pro_v1` localStorage key. Do not clear, rename, or overwrite this store during future integration.
- This snapshot is retained for safe, reviewable edits only. It has not been redeployed.
- The report app currently has no production D1 binding. Its operational integration is being added through the authenticated read-only API in PR #517.
- Do not publish this worker until the existing report features, stored data compatibility, iPhone UI, and online/offline behavior have been verified.
