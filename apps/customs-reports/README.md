# Customs Reports source status

The production Worker `customs-reports` retains version 9 in Cloudflare version history:

- Uploaded version 9: `aa904ed2-0cb6-488a-abfd-a78116ec1d2c`
- Active production rollback: version 4, deployment `77189e4d-ccb0-42b7-8944-226088c9df63`

The report app's HTML is stored as a gzip payload in the Worker module, not yet as an editable repository source file. Do not treat this directory as a complete source snapshot.

The current app uses the existing `customs_tracker_pro_v1` localStorage key. Do not clear, rename, or overwrite this store during future integration.

The app has not yet been connected to the Customs OS read-only snapshot API. PR #517 builds that API in a separate draft branch only. Do not publish a new Reports Worker until the full app source is extracted, existing local data compatibility is checked, and online/offline behavior is verified.
