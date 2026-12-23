# Production release approval — 2026-12-23

This marker records the user's explicit approval to re-run the guarded production deployment after the mobile JavaScript smoke-test parser fix.

- Application/workflow commit: `9796a7a206975bf11290509a755449d55f3bf3a0`
- Included fix: extract the mobile module script URL from the active HTML without relying on incorrectly escaped capture groups or attribute order.
- Runtime change: none in this marker; the production Worker asset lookup fix is included in the preceding merged commit.
- Database migrations/data changes: none.
- Supabase changes: none.
- Paid services: none.

The release workflow still must pass its production deployment and live-domain smoke tests before the deployment is considered complete.
