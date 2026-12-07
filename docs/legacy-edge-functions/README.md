# Legacy Supabase Edge Function sources

## Status: reference-only

These files are preserved as migration inputs and historical evidence. They are **not** deployed, registered as Worker routes, imported by runtime code, or configured as Supabase deployable functions from this directory. Do not add them to a deployment bundle. The ported implementations will be created separately under the Worker architecture and reviewed in their own changes.

The seven folders below were recovered from the user-provided export for Supabase project `bjngfgiecvihofemptub`. The original source files and accompanying `deno.json` files were copied by reusing their existing Git blob objects. Their Git blob IDs and byte sizes match the export byte-for-byte; the source contents were not edited.

## Approved migration order

1. `vessel-multi-source` — first Worker route candidate; pure scraper, no Supabase table access.
2. `sync-vessel-ais-v2` — second; OpenWaters integration, candidate for a Cron Trigger.
3. `ai-voice` — third; port authentication to the Cloudflare session model and replace Supabase Storage with R2 in the separate implementation.
4. `customs-circular-ingestor` — fourth; port as a scheduled ingestion workflow and use R2 for source PDFs.
5. `knowledge-memory-worker` — last; largest dependency surface, including OCR, embeddings, Telegram archive and knowledge activation.

The following are **not** port candidates:

- `release-quarantined-chat-files`: retired/decommissioned stub. Keep as reference only; do not port.
- `sync-vessel-ais`: do not port. Retire only after the frontend and Worker caller audit proves there are no remaining callers.

This order is the approved project sequence and takes precedence over any different order mentioned in the upstream export notes.

## Source manifest and SHA-256

| Source file | Bytes | SHA-256 |
|---|---:|---|
| `ai-voice/index.ts` | 6,141 | `0e0cec22c47756f9a4e3feb021e92962aa6fee58ecd7e3fea575835fbac330e9` |
| `ai-voice/deno.json` | 2 | `44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a` |
| `sync-vessel-ais-v2/index.ts` | 5,107 | `e65548410c015553c699d7567d6c0ac7f93118c47aa0a4830601c4129deceaa0` |
| `sync-vessel-ais-v2/deno.json` | 14 | `511ad3cbe225fcdcf4947a23554c76ef9856a805a191217456c1db50ce3fe87c` |
| `release-quarantined-chat-files/index.ts` | 507 | `4919440dc34fe42bd0a9a05d14b056866f96d757c049f36a50f8e4bdf41d3c4f` |
| `customs-circular-ingestor/index.ts` | 28,413 | `364f7a8a9b53ba13bf7e5f6155c272154dd6f9f19ccc9f63fb7d078cd61099e0` |
| `vessel-multi-source/index.ts` | 5,610 | `dac8eb55d5d4fb661acd7d00858c5f70647fc414f158f85c5d2b5c5ec4b047e0` |
| `sync-vessel-ais/index.ts` | 3,159 | `0f766f69f705bfe35be013c4306cd7d6dc35e14e5058b3d29765efbe1d187af7` |
| `sync-vessel-ais/deno.json` | 35 | `e38958736510b3962d8f023832253729dd918fdd4ececbc38e18ffe5f1bbe9d7` |
| `knowledge-memory-worker/index.ts` | 49,935 | `f921c73f1ea4f840907f307730c281e2743cdcc5910195ccfd25e7b396d293ae` |

## Porting and secret-handling notes

- `ai-voice`: existing behavior references profiles, customs documents and Storage. The separate Worker port must use Cloudflare session authentication and R2, retain the 15 MB audio limit, and preserve the Groq → Workers AI → OpenAI fallback order.
- `sync-vessel-ais-v2`: uses OpenWaters and the `vessels` data model. Source modes include `health`, `lookup-mmsi`, `live-caspian`, and the default tracked-vessel sync.
- `customs-circular-ingestor`: references knowledge source/page-extraction data and the `customs-knowledge` Storage bucket; it reads IranImpex RSS and the `Gomrok_news` Telegram source. The original source contains a SHA-256 verifier for a shared worker token and hard-coded organization/creator identifiers; move the expected token to a Worker secret and move deployment-specific identifiers to configuration in the port. The hash is not the token itself.
- `knowledge-memory-worker`: references knowledge chunks, page extractions, sources, worker state, messenger chats/connections and legacy RPCs. Its original code has a fallback Supabase publishable/anonymous key; remove that fallback in the Worker port. Supabase Vault values are not part of this export: issue new bot tokens and store them only as Worker secrets.
- Never commit API keys, bot tokens, webhook secrets, VAPID private keys or other secret values. Use Worker secrets/configuration. No production secrets are migrated by this reference archive.

## Safety boundary

This PR only adds reference documentation and source files. It does not modify Worker runtime handlers, frontend callsites, Wrangler deployment bindings, D1 schemas, D1 migration SQL, production routing, or Supabase endpoints. No D1 migration is executed by this PR.
