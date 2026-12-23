# Production release approval — 2026-12-23

This release marker records the user's explicit approval to publish the mobile static-asset routing fix merged in PR #476.

- Application commit: `6ca590e1874c9b8436237ef47ab33a820004f3dc`
- Scope: route `/assets/*` through the production Worker so mobile-origin asset requests reach the existing canonical-origin remapping logic.
- Runtime change in this marker: none.
- Database changes: none.
- Supabase changes: none.
- Production deployment mechanism: guarded `Customs OS Production Deployment` workflow.

This file records deployment approval only; it does not claim that production deployment has completed.
