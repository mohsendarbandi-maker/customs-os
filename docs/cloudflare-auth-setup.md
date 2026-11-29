# Cloudflare D1 administrator login setup

This procedure is for the isolated **Staging** D1 database only. Do not use it against Production.

## What the Worker expects

- Login: `POST /api/auth/login` with `{ "email": "...", "password": "..." }` over HTTPS.
- Sessions: D1-backed, opaque random token; only its SHA-256 hash is stored in `customs_admin_sessions`.
- Cookie: `__Host-customs_os_session`, `Secure; HttpOnly; SameSite=Lax; Path=/`, with no `Domain`.
- Rate limit: the existing `customs_os_auth_login_attempts` table. No new lockout column or D1 write is required for this code.
- Password verifier: self-describing `pbkdf2-sha256$iterations$salt-hex$derived-key-hex`.
- The current KDF iteration count is read only from `worker/auth-password-parameters.json`. The Worker, local generator, tests and CI all consume that file.
- `AUTH_PEPPER` is not used by this login flow. Do not create or populate an `AUTH_PEPPER` secret for it.
- No `/api/auth/challenge`, proof endpoint or public bootstrap endpoint is implemented.

## 1. Confirm Staging readiness

Review the read-only checks in the Staging Worker workflow before inserting a credential:

- the live domain-to-Worker map must show that neither Production hostname is routed to the Staging Worker;
- the D1 target must be `customs-os-migration-staging`;
- `customs_admin_credentials`, `customs_admin_sessions`, `customs_os_auth_login_attempts`, `customs_os_auth_events`, and the needed profile/session columns must exist;
- the workflow reports only credential row counts and schema column names. It does not select or print verifier, password, cookie, or profile ID values.

The existing additive migration `supabase/migrations-cloudflare/0015_admin_password_credentials.sql` creates `customs_admin_credentials` when it does not exist. The workflow does **not** apply migrations. If the read-only audit says the table is missing, review and explicitly apply that SQL to Staging D1 first; do not apply it to Production.

## 2. Generate the verifier locally

On a trusted computer with Node.js 22 and this repository checked out:

```bash
npm install
npm run auth:verifier
```

The password prompt does not echo the password. Do not pass the password as a command-line argument, environment variable, GitHub Secret, or chat message. The command emits one verifier line to the **local terminal only** so it can be pasted into the Staging D1 operation below. It does not write a file.

The format includes its own algorithm and iteration count, so later code can accept previously issued supported verifier versions while new verifiers use the current shared parameter.

## 3. Link the verifier to the existing owner profile

The legacy `profiles` table does not store an email address. The D1 auth record links by `user_id`; the Staging readiness report therefore shows the number of active owner profiles, not their IDs.

Use the schema column inventory from the Staging audit to choose the matching SQL shape. First confirm that the active owner profile count is exactly one, and that the credential row count is zero or one.

### If the table has only `email`, `user_id`, `verifier`, `created_at`, `updated_at`

Replace only `<PASTE_LOCAL_VERIFIER>` with the locally generated verifier and run this against the Staging D1 database:

```sql
INSERT INTO customs_admin_credentials (email, user_id, verifier)
SELECT
  'admin@darbandicommercial.ir',
  p.id,
  '<PASTE_LOCAL_VERIFIER>'
FROM profiles AS p
WHERE p.role = 'owner' AND p.is_active = 1
ON CONFLICT(email) DO UPDATE SET
  user_id = excluded.user_id,
  verifier = excluded.verifier,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
```

### If the table also has legacy columns `id`, `password_salt`, `password_hash`, `iterations`

Split the local verifier on `$`. For this format:
- field 1 is the algorithm name;
- field 2 is the iteration count;
- field 3 is the salt hex;
- field 4 is the derived-key hex.

If the audit showed one existing row for the administrator email, use this `UPDATE` (it resolves the single active owner profile without printing or copying its ID):

```sql
UPDATE customs_admin_credentials
SET
  user_id = (SELECT id FROM profiles WHERE role = 'owner' AND is_active = 1 LIMIT 1),
  password_salt = '<SALT_HEX_FROM_VERIFIER>',
  password_hash = '<DERIVED_KEY_HEX_FROM_VERIFIER>',
  iterations = <ITERATIONS_FROM_VERIFIER>,
  verifier = '<PASTE_LOCAL_VERIFIER>',
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE lower(email) = lower('admin@darbandicommercial.ir');
```

If it showed zero rows, insert the legacy required columns as well:

```sql
INSERT INTO customs_admin_credentials
  (id, email, password_salt, password_hash, iterations, updated_at, user_id, verifier)
SELECT
  1,
  'admin@darbandicommercial.ir',
  '<SALT_HEX_FROM_VERIFIER>',
  '<DERIVED_KEY_HEX_FROM_VERIFIER>',
  <ITERATIONS_FROM_VERIFIER>,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
  p.id,
  '<PASTE_LOCAL_VERIFIER>'
FROM profiles AS p
WHERE p.role = 'owner' AND p.is_active = 1;
```

Do not use the legacy insert if a row already exists; update that row instead. Do not execute both SQL variants. A zero-row or multi-row result is a stop condition; do not guess a profile ID or create another owner.

After insertion/update, verify only non-secret metadata (row count, linked user ID present, verifier length). Never select the verifier itself, paste it into CI logs, or commit it.

## 4. Test Staging login

After the verifier row has been inserted manually, test login on the isolated Staging Worker hostname first. Confirm:
1. `/api/auth/login` returns `authenticated: true`;
2. the browser receives the single `__Host-customs_os_session` cookie with the required attributes;
3. `/api/auth/session` restores the profile;
4. `/api/auth/logout` revokes the D1 session and clears the cookie.

Production Worker source has the same routes prepared, but Production deployment and domain rebinding are separate operations and require explicit approval.
