# Production deployment approval

Authorized by the user on 2026-12-24 to publish the PDF Studio true full-screen mobile scanner and AI region editor (PR #496, merge commit 7eec8b1d4e1114408ee91c25a86c5b73532e86fe).

The release includes viewport-aligned camera cropping, persistent live video under AI/manual editing layers, portrait mobile camera detection fixtures, and optional AI image analysis through the existing authenticated /api/ai route. No API contract, Cloudflare binding, secret, database, D1 migration, or Supabase data/schema changes are included.

Authorized by the user on 2026-12-24 to publish the smart-scanner background-frame rejection and reliable auto-capture changes (PR #498, merge commit 16c478b0ed9de7a973ef395f8072964a2692164b). Build checks (unit tests, TypeScript, lint, production build) and fake-camera E2E passed, including flat, tilted, low-light, background/table-frame, and partial-document/manual-recovery scenarios. No D1 migrations or writes, Supabase data/schema changes, Cloudflare secrets, or bindings are included.
