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

The next required implementation step for a fully D1-authenticated experience is a server-to-server identity bridge:
1. Authenticate the browser against the existing D1 session in the Cloudflare Worker.
2. Forward a signed, short-lived, organization-scoped identity assertion to the Supabase messenger gateway.
3. Verify that assertion server-side before reading messenger connections/messages or sending replies.
4. Keep bot credentials in Supabase Vault and never expose them to the browser.
5. Reject expired, replayed, cross-organization, and unsigned requests.

No shared bridge secret has been committed or configured in this PR. No production deployment, secret rotation, webhook re-registration, or database write has been performed. The bridge remains a release gate until its secret can be safely configured in both environments and the authentication contract is tested.

## Access scope

Bot API access exposes only chats and messages that the configured bot can receive. It does not expose a user's complete personal contacts or arbitrary historical private-account messages. Full personal-account control requires an official supported user-account API.
