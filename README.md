# Letterly

CSV mail merge for **Gmail and Microsoft 365 Business**, with custom **HTML and plain-text templates**, personalized previews, and delivery reports.

Upload a CSV, map name/email columns, upload or write your template using `{{name}}`, connect an email account, then review and confirm sending. Invalid rows and duplicate email addresses are excluded. Each recipient gets a separate message.

## Host on Vercel

Upload this project to GitHub and import the repository in Vercel. The included `vercel.json` selects `npm run build` and `dist/` as the output. Use Node.js 24.x. No backend, database, or secret environment variables are needed.

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the complete GitHub/Vercel steps and the required Google and Microsoft OAuth app registrations. Public client IDs are entered in the app's Email accounts screen. Never enter a client secret or mailbox password.

## Custom templates

Upload `.html`, `.htm`, or `.txt` files in the template editor. Add the subject separately. Supported fields include `{{name}}`, `{{email}}`, and CSV column headers. HTML recipient values are escaped, active content is sanitized, and previews are sandboxed. Saved templates preserve their format. An HTML example is in `dist/examples/thank-you.html`.

## Sending behavior

Microsoft uses delegated Graph `Mail.Send` and `User.Read` with MSAL authorization code + PKCE. Gmail uses Google Identity Services and Gmail API. CSV contacts and tokens stay in browser memory; public app IDs and saved templates are stored in localStorage. Keep the tab open during sending.

Sending is sequential, pauses on errors, and does not automatically replay attempted recipients. Export reports before closing or refreshing. `Sent` means accepted by the provider, not confirmed inbox delivery. Gmail and Exchange Online sending limits and administrator policies apply.

## Development

```sh
npm ci
npm run build
npm test
```

Serve `dist/` with an HTTP static server. Build bundles Microsoft MSAL and DOMPurify locally so Vercel serves those libraries with your app. The committed bundle permits static hosting as well. Unit and DOM-based UI tests use mocked provider responses; they do not prove live mailbox access or send actual email.

## Volunteer event mail merge

CSV headers `Volunteer Name`, `Location of the event happend`, `Event name`, and `gmail` are recognized automatically. Use `{{volunteer_name}}`, `{{event_location}}`, `{{event_name}}`, and `{{email}}` in the subject or template. The editor provides insert buttons, four column mappings, and per-volunteer previews. Downloadable CSV and template examples are in `dist/examples/`.
