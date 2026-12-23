# Production release approval — 2026-12-23

This marker records the user's explicit approval to publish the mobile HTML CDN cache-bypass fix merged in PR #484.

- Application commit: `8f2ad4a6478e20a8d548aba123d56c3f6e835de7`
- Scope: explicitly disable CDN storage for the dynamic HTML shell and make mobile smoke checks wait for the active build signature and valid JavaScript asset while recording cache/PoP diagnostics.
- D1 migrations or data changes: none.
- Supabase changes: none.
- New paid services: none.

This marker records release approval only; it does not assert that production deployment or the live mobile smoke test has completed.
