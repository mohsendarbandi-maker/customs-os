# Telegram and Bale inbox integration — 2026-12-06

## Implementation update

The Telegram/Bale inbox is now a first-class tab in the main Chat workspace instead of a separate modal:
- Added **بله و تلگرام** to the main conversation folder strip for owner/admin users.
- The inbox panel supports embedded rendering and fills the chat workspace.
- The internal D1 chat list and internal conversation handling remain unchanged.
- Inbox visibility is deliberately restricted to `purpose='inbox'` destinations for Telegram/Bale. Daily-report and file-archive destinations remain excluded from ordinary conversations.

## Read-only production data verification

A read-only query on 2026-12-06 confirmed:
- One enabled Bale inbox destination with 44 logged messages.
- One disabled Bale destination with 3 logged messages.
- One enabled Telegram inbox destination with 10 logged messages.
- Telegram daily-report destinations (12 and 84 logged messages) are intentionally excluded.
- Telegram file-archive destinations (including one with 5 logged messages) are intentionally excluded.

No message records, connection records, credentials, or webhook registrations were modified by this verification.

## Important authentication limitation

The current `MessengerInboxPanel` obtains a Supabase Auth access token using `supabase.auth.getSession()` and sends it to the existing `/api/messenger/*` gateway. The current Chat V2 operational session is D1-backed. If the browser has only a D1 session and no valid Supabase Auth session, the messenger inbox API will return an authentication error even though the UI tab is visible.

The D1-to-Supabase identity bridge is now implemented in code:
1. Cloudflare Worker authenticates the existing D1 session and restricts bridge signing to owner/admin inbox routes.
2. Worker signs method, path, user ID, organization ID, role, timestamp, one-time nonce, and body hash with HMAC-SHA256.
3. Supabase Edge Function verifies the signature, timestamp window, organization-scoped active profile, and manager role.
4. A service-role-only nonce ledger rejects replayed assertions and deletes entries older than ten minutes on each accepted bridge request.
5. The browser may call the same-origin inbox endpoints without a Supabase Auth bearer token; bot credentials remain in Supabase Vault.

Release configuration is still required: set the same high-entropy value (at least 32 characters) as `MESSENGER_BRIDGE_SECRET` in the Cloudflare Worker `customs` secret store and the Supabase Edge Function secrets. Apply the additive nonce migration, deploy the Edge Function and Worker, then test D1-only owner/admin access, replay rejection, role isolation, and organization isolation. The secret is not hard-coded or committed. No production secret, migration, or deployment has been changed by this PR.

## Access scope

Bot API access exposes only chats and messages that the configured bot can receive. It does not expose a user's complete personal contacts or arbitrary historical private-account messages. Full personal-account control requires an official supported user-account API.
