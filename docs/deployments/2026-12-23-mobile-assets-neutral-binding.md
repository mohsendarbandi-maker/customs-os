# Production release approval — 2026-12-23

This release marker records the user's explicit approval to publish the mobile static-asset binding fix merged in PR #477.

- Application commit: `9551e89b05628c2e06cb922c8b5f42da3d85bcae`
- Scope: resolve Worker static assets via a neutral URL origin; Cloudflare ASSETS matching is pathname-based.
- Production smoke check: verify the mobile HTML build signature and fingerprinted JavaScript response, and record same-path primary-host diagnostics on failure.
- Database changes: none.
- Supabase changes: none.
- New paid services: none.

This file records deployment approval only; it does not claim that production deployment has completed.
