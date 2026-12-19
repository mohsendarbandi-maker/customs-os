# Stage 2 shipment data restoration

- Merged PR: #382 (`d216d67cd2e30a6d9af43353cfd87df4da6cd5ae`).
- Fix: persisted Cloudflare D1 stage-2 data is authoritative when reopening a shipment; stale local drafts no longer mask saved fields.
- Bank branch code, bank name, branch, and LC values are restored from structured stage-2 fields or the preserved source document text, with registration-order fallback.
- Worker persistence and Persian smart-paste extraction now include the bank fields.
- Regression coverage: Persian extraction and D1 API persistence.
- No D1 schema migration and no production data rewrite.
- Main build, unit tests, typecheck, lint, and application build passed before production deployment was requested.
