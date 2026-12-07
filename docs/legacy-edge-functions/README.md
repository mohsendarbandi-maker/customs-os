# Legacy Supabase Edge Function source snapshots

These files are preserved for migration reference only. They are not deployed by this repository and must not be treated as active runtime code.

The original user-provided archive `supabase-missing-edge-functions.zip` remains the authoritative bundle. The following source entries are preserved from that archive. The `vessel-multi-source` source and both `deno.json` files are exact text matches to the repository's archived originals. The `sync-vessel-ais-v2/index.ts` copy has the same source content with one additional trailing newline introduced by the repository file writer; its source hash below refers to the original archive entry.

| Archive path | Repository path | SHA-256 of original archive entry |
|---|---|---|
| `edge-sources/vessel-multi-source/index.ts` | `docs/legacy-edge-functions/vessel-multi-source/index.ts` | `dac8eb55d5d4fb661acd7d00858c5f70647fc414f158f85c5d2b5c5ec4b047e0` |
| `edge-sources/sync-vessel-ais-v2/index.ts` | `docs/legacy-edge-functions/sync-vessel-ais-v2/index.ts` | `e65548410c015553c699d7567d6c0ac7f93118c47aa0a4830601c4129deceaa0` |
| `edge-sources/vessel-multi-source/deno.json` | `docs/legacy-edge-functions/vessel-multi-source/deno.json` | `44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a` |
| `edge-sources/sync-vessel-ais-v2/deno.json` | `docs/legacy-edge-functions/sync-vessel-ais-v2/deno.json` | `511ad3cbe225fcdcf4947a23554c76ef9856a805a191217456c1db50ce3fe87c` |

## Migration notes

- `vessel-multi-source`: the D1 Worker already contains a hardened implementation in `worker/vessel-multi-source-api.ts`; this PR wires the legacy endpoint names to that implementation after D1 session and same-origin checks.
- `sync-vessel-ais-v2`: the D1 Worker already contains an implementation in `worker/sync-vessel-ais-api.ts` and the authenticated `/api/maritime/ais/sync` route. This PR additionally maps the legacy function endpoint names to that D1 implementation.
- The legacy source snapshots still contain Supabase SDK usage where applicable. That is intentional for historical comparison; do not import them into the Worker.
- Remaining archive functions will be preserved and assessed in subsequent small PRs before any port or retirement decision.
- No Supabase function is deployed, no secrets are changed, and no production data is modified by this PR.
