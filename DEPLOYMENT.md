# GitHub → Vercel deployment and account setup

Keep the existing Vercel project connected to GitHub. Use Node 24.x, build `npm run build`, output `dist/`. Vercel discovers the new `api/mail.mjs` function alongside the static app. Commit/push when you are ready; development tests neither deploy nor send real emails.

## Recommended: secure account server

1. Create a Supabase project. Run [server/schema.sql](server/schema.sql) in its SQL editor. It creates session and attempt tables, enables RLS and denies browser roles. Never add anonymous policies for these tables. Use the server service-role key only in server environment variables.
2. Set the following Vercel variables in the appropriate environment. Do not prefix secrets with VITE_ or NEXT_PUBLIC_, return them through APIs, or commit `.env` files.

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Exact canonical HTTPS origin, no path/trailing slash |
| `SUPABASE_URL` | Supabase project HTTPS URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server service-role secret |
| `TOKEN_ENCRYPTION_KEY` | Random 32-byte key, base64 encoded |
| `GOOGLE_CLIENT_ID` | Google Web application client ID |
| `GOOGLE_CLIENT_SECRET` | Google Web application secret |
| `MICROSOFT_CLIENT_ID` | Entra application client ID |
| `MICROSOFT_CLIENT_SECRET` | Entra confidential Web application secret value |
| `MICROSOFT_TENANT_ID` | Tenant UUID/domain, or `organizations` for multitenant registration |

Generate the encryption key locally using `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Paste it into server secret settings and retain a secure backup; rotating it requires reconnecting existing accounts. `.env.example` lists names only. Configure either or both providers. With server mode enabled, public-ID fields in the UI are legacy static-mode settings and are ignored for server connections.

3. Register provider callbacks below. Deploy only when you choose. The canonical domain's Email accounts page should report “Secure server sessions enabled.” Connect, then refresh to verify recovery. Custom domains, preview URLs and browsers have separate cookies and IndexedDB workspaces.

## Google server OAuth

Enable Gmail API in Google Cloud, configure OAuth branding/consent and test users, and create a **Web application** OAuth client. Register this exact authorized redirect URI, including query string:

```text
https://YOUR-DOMAIN/api/mail?action=callback&provider=gmail
```

The server requests `gmail.send` and `userinfo.email`, authorization code + PKCE and `access_type=offline`. Explicit connection requests consent to obtain a refresh token. The client secret stays on the server. Verification may be required beyond test users; Gmail sending is a sensitive scope. Do not use a service account for a personal mailbox or enable domain-wide delegation.

Google refresh tokens can expire, be revoked or be invalidated by account/app policies. External apps in Testing generally have seven-day refresh tokens for these scopes. Reconnect when needed. See [Google web-server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) and [refresh-token expiration](https://developers.google.com/identity/protocols/oauth2#expiration).

## Microsoft server OAuth

Register an Entra application for your organization or organizational directories for multitenant use. Under Authentication add a **Web** platform callback:

```text
https://YOUR-DOMAIN/api/mail?action=callback&provider=microsoft
```

Add Graph delegated `User.Read` and `Mail.Send`; the server also requests `offline_access`. Obtain administrator consent when necessary. Create a secret under Certificates & secrets; put its **value** in Vercel only and track its expiry. This callback must be Web, not SPA: codes are redeemed on the server. Existing SPA registration can retain `/auth.html` for static fallback.

Renewal stores rotated refresh tokens. Revocation, expired credentials, conditional access, sign-in frequency or MFA policies may require another sign-in. An active Exchange Online mailbox is required. See [Microsoft authorization-code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) and [Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail).

## Static-only compatibility

Without server variables, `/api/mail?action=status` returns `configured:false`; plain static hosts without the API can also use this mode. Campaigns/assets persist locally; sending remains foreground with Web Locks and saved attempts.

Google: enable Gmail API, configure consent and test users, create a Web application client, and register the exact site origin under Authorized JavaScript origins. Enter its public ID in Email accounts. GIS browser access tokens stay in memory; reconnect after refresh or expiry. This flow cannot securely provide durable offline renewal to the frontend.

Microsoft: register a **SPA** platform redirect `https://YOUR-DOMAIN/auth.html`, delegated `Mail.Send` and `User.Read`, and enter the public client ID/tenant. No secret is used. MSAL owns its sessionStorage cache and calls acquireTokenSilent on refresh/before sending. This supports same-tab refresh, not guaranteed browser restart recovery. SPA refresh tokens typically last 24 hours; privacy controls and organization policy may require interactive sign-in. See [MSAL token lifetimes](https://learn.microsoft.com/en-us/entra/msal/javascript/browser/token-lifetimes).

## Architecture and operations

- Drafts, CSVs, CMS fields, visual blocks and immutable image bytes are **browser-only IndexedDB**, not shared storage. Templates/public legacy IDs remain in localStorage. Export backups contain personal data but no OAuth tokens. Protect them and export before clearing browser data or changing domains.
- Supabase stores encrypted OAuth credentials and a durable attempt ledger, not campaign drafts or image blobs. Account cookies are opaque, Secure, HttpOnly, SameSite=Lax, valid for 30 days. AES-256-GCM protects tokens. OAuth state and PKCE verifier use an encrypted ten-minute cookie. POST actions require the exact Origin; callbacks validate state/PKCE. Responses are no-store. Do not log cookies, request bodies, authorization codes, mail content or tokens.
- API actions: `status` returns metadata only; `connect` starts OAuth; `disconnect` deletes the session and clears its cookie; `history` retrieves mailbox/lineage attempts; `send` renews, validates, claims and submits once. Disconnect does not revoke provider-wide consent; use provider account settings for that.
- The unique key `(sender mailbox, campaign lineage, normalized recipient)` serializes attempts before submission. Lost responses, function interruption and failed final database writes remain Unconfirmed. Every attempted recipient remains blocked; there is no automatic retry or reset. Inspect Sent manually. Provider acceptance is not inbox delivery.
- Sending is foreground and sequential. **There is no background queue, scheduled sending, shared workspace login or collaborative editing.** Keep the tab open. Reliable unattended sending would need an authenticated durable queue/worker, pacing, lifecycle controls and reconciliation, not work continuing inside a Vercel function after disconnection.
- Images use Gmail multipart/related Content-ID or Graph inline fileAttachment. No public image bucket is required. New uploads get new IDs; replacement does not mutate other campaigns. Archive hides an image but retains its bytes. Public HTTPS source images must remain public and stable. UI payload cap is 2.5 MB; API cap is 3 MB; provider/Vercel limits also apply.
- Keep production and preview credentials/databases separate. Restrict Vercel/Supabase access, back up the database, and set appropriate retention for personal data. Periodically delete expired sessions (`expires_at < now()`); retain attempts while campaigns/backups remain in use. Do not delete attempts to resolve uncertain delivery.
- New campaigns intentionally start new mailings. Copies retain lineage/history. Browser data loss also loses campaign IDs; the server cannot infer that a newly created ID represents a previous mailing. Preserve workspace backups and reports. Restore merges attempts and assets without clearing prior history.

## Validation and remaining setup

Run `npm ci`, `npm run build`, `npm test`. Tests use mocked providers/database calls, jsdom and fake-indexeddb. They cover refresh recovery, campaign isolation, stale saves, lineage, atomic claims, uncertainty, encryption/tampering, token rotation, personalization, visual tables, sanitized previews and both providers' image payloads. No credentials or real email are used.

Supabase provisioning, secrets, OAuth registrations and live consent remain operator setup. Before production mailing, separately authorize a controlled manual test of consent, renewal, reconnect, database permissions and Outlook/Gmail rendering. Automated DOM tests cannot prove live provider policies, a real database's constraints or email-client rendering. No push, external deployment, provisioning or real sending is performed by this change.
