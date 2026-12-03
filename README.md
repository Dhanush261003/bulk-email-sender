# Letterly

Continue using the existing CSV mail merge workflow with Gmail and Microsoft 365, HTML/TXT templates and GitHub → Vercel deployment. No emails are sent until you review, consent and confirm.

## Campaigns and storage

Create, rename, save, duplicate and switch campaigns using the campaign bar. Changes save automatically to **IndexedDB in this browser**: audience, CSV mapping, template/source, visual blocks, CMS defaults, image bytes, workflow step and delivery history. This is **not shared or server-backed draft storage**. Clearing site data, changing browser/profile or moving domains removes access to these drafts. Export a workspace backup; restore merges it with saved campaigns and preserves existing attempts. Backups contain personal data and images, never OAuth tokens.

The optional Vercel backend stores **encrypted OAuth credentials and delivery attempts** in Supabase Postgres. It does not sync drafts or host images. Configure it for persistent Gmail access and durable duplicate-send protection across sessions. See [DEPLOYMENT.md](DEPLOYMENT.md).

New campaigns start clean. Duplicating makes an independent editable copy, retains its history and shares its delivery lineage: recipients attempted in either copy cannot be automatically resent. Importing a CSV, clearing an audience, changing accounts or refreshing never resets attempts. Create a new campaign intentionally for a separate mailing.

## Visual editor and personalization

Choose Visual blocks to create text, headings, links, buttons, images and spacers. Select a block to edit text, bold/italic/underline, colors, alignment, font size, spacing, link or image width; reorder with Up/Down. Text is plain text with formatting controls. The editor generates presentation tables with inline styles. Imported HTML stays in source mode; switching to blocks starts a separate layout. “Restore source from before visual editing” recovers the original source. HTML and TXT imports and exports remain available. HTML export with images is self-contained; importing it converts embedded image bytes back into immutable library assets and CID references.

Keep `{{volunteer_name}}`, `{{email}}`, `{{event_name}}`, `{{event_location}}`, and the existing `{{name}}` alias. Add `{{content1}}`, `{{content2}}`, `{{content3}}` or named campaign fields in Campaign fields / CMS. Extra CSV columns become fields; headers are lowercased and whitespace becomes underscores. Nonempty CSV values override campaign defaults; blank/missing CSV values fall back to defaults. Identity names and email come from the mapped CSV. Field chips insert into the focused subject/source or selected visual text block. Every referenced field is required for every eligible row. Missing values and multiline personalized subjects block sending. Recipient and campaign values are escaped in HTML, not treated as raw markup.

## Images and previews

Upload PNG, JPEG, GIF or WebP to the reusable library, then insert into a visual image block or replace its selected image. A new upload receives a new immutable ID. Replacement changes only that block; other campaigns retain the original image. Archive hides an asset from the picker but retains bytes needed by saved campaigns. Source HTML can reference library images as `src="cid:ASSET-ID"` (IDs are also visible in exported workspace JSON); public HTTPS URLs also work. Relative, local, blob and data URLs are blocked for sending. Imported private or expiring HTTPS links cannot be verified as publicly accessible; prefer library images.

Sending attaches referenced images inline: multipart/related MIME + Content-ID for Gmail, Graph fileAttachment + isInline/contentId for Microsoft. No temporary browser URLs or public upload service are needed. Each upload is limited to 500 KB; total personalized send payload is limited to 2.5 MB in the UI (3 MB API ceiling). Image bytes are included with each message. Some clients show inline images as attachments or block image display; WebP support varies, so PNG/JPEG is preferable for broad compatibility.

Preview each eligible recipient at desktop (600px) or mobile (360px) width. HTML is sanitized, custom values are escaped, and the iframe has an empty sandbox, no referrer and a restrictive CSP. Inline images are resolved only inside the preview. Embedded styles and table layouts are retained; local paths and CSS URL fetches are excluded. Browser previews approximate emails: Outlook/Gmail may alter styles, fonts, spacing, dark-mode colors, image display and responsive behavior. Review real client rendering in a separate, explicitly authorized test mailing before production use.

## Account lifecycle and safe sending

Server mode uses OAuth authorization code + PKCE, Secure/HttpOnly/SameSite cookies, server-side renewal and encrypted database credentials. Frontend code contains no passwords or client secrets and never puts access tokens in localStorage. Google requires offline consent for a refresh token. Microsoft requires renewed authorization when its policies, consent, MFA or refresh-token validity require it. Revocation, account changes, application changes and the 30-day Letterly session expiry can require reconnecting. Google external apps in Testing commonly have seven-day refresh-token expiry for these scopes.

Static hosting remains supported: Gmail's browser token flow cannot restore tokens after refresh and requires Connect Gmail again; Microsoft MSAL uses sessionStorage and acquireTokenSilent to restore this tab's cached account and renew when allowed. MSAL owns that cache; Letterly does not serialize access tokens to localStorage. Browser privacy restrictions, closed sessions, expired SPA refresh tokens or organization policies may require interactive Microsoft sign-in. The account screen states which mode is active.

Sending is **foreground, sequential, not a background queue**. Keep the tab open. Web Locks prevent simultaneous sending tabs in the same origin. IndexedDB persists an Unconfirmed attempt before contacting the provider, and the server atomically claims `(sender, campaign lineage, recipient)` before submission. Failure to claim prevents submission. Every attempted address stays blocked, including failures and uncertain results. A response lost after submission cannot prove whether an email was accepted; Letterly flags Unconfirmed and never retries automatically. Check Sent manually. Sent means provider acceptance, not inbox delivery. Reports include historical attempts even if recipients were removed from the CSV. There is no “retry uncertain” button.

The backend is a private single-operator mail-merge service: possession of the opaque account session authorizes sends from that mailbox. It is not a multi-user collaboration or background worker platform. Clearing local drafts loses their campaign IDs; the server cannot infer that an intentionally new campaign should be the same mailing. Retain backups and reports. Future reliable unattended sending would require an authenticated durable queue/worker, pacing, explicit job lifecycle and reconciliation—not a Vercel function running after a browser disconnects.

## Development and validation

The original refresh failures came from Gmail's in-memory GIS token flow, MSAL's explicit memory-only cache and the lack of silent acquisition. Audiences, selected provider, mapping and delivery attempts were in variables/Maps; CSV import and Clear also discarded the ledger. HTML previews lost full-document body attributes, added their own padding, had no controlled mobile/desktop width and could contain recipient-inaccessible image paths. These are addressed by the account server/MSAL recovery, IndexedDB journal, preserved body presentation, explicit preview widths and inline image payloads.

```sh
npm ci
npm run build
npm test
```

`dist/` contains the maintained application source; build bundles MSAL and DOMPurify from `src/vendor-entry.mjs`. Serve `dist/` for static mode or use Vercel's local development environment for API mode. Do not use a file URL. Tests use jsdom, fake-indexeddb and mocked provider/database responses. They validate persistence, isolation, delivery claims, renewal, encryption, personalization, image payloads and editor/preview DOM behavior without sending real email. They do not validate live provider consent, a provisioned database, or email-client rendering.
