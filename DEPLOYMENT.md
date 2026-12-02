# Deploy Letterly from GitHub to Vercel

## 1. Upload the project to GitHub

1. Download and unzip the `letterly-vercel.zip` archive supplied with the app.
2. Create a GitHub repository. Use **Add file → Upload files** to upload the **contents** of the extracted folder. `package.json`, `package-lock.json`, and `vercel.json` must be at the repository root.
3. Include `dist/`, `scripts/`, `src/`, the tests, and documentation. Do not upload `node_modules/`, private CSV files, passwords, tokens, or client secrets. No secret environment variables are required for this browser-only app.

## 2. Import it into Vercel

1. In Vercel choose **Add New → Project**, connect GitHub, and import the repository.
2. Set **Root Directory** to the directory containing `package.json` (leave it blank if files are at the root).
3. Use **Other** as the Framework Preset. The included `vercel.json` sets the build command to `npm run build` and output directory to `dist`.
4. Use **Node.js 24.x**. Vercel installs dependencies from `package-lock.json`, then builds the Microsoft sign-in and HTML sanitizer bundle. There are no server functions or databases.
5. Deploy, then open the production URL. Prefer a stable production URL or custom domain for OAuth. Every temporary preview deployment has a different origin and needs its own OAuth registration if used for sign-in.

## 3. Connect Microsoft 365 Business Standard

The signed-in user needs an active Exchange Online mailbox and the organization must allow this application. Business Standard includes Exchange Online, but a license alone does not override administrator consent policies or sending restrictions.

1. Open Microsoft Entra admin center → **Identity → Applications → App registrations → New registration**.
2. For an app used only in your company, choose **Accounts in this organizational directory only**. For users in other companies, choose **Accounts in any organizational directory** and expect each organization to apply its own consent policies.
3. Under **Authentication → Add a platform**, choose **Single-page application**. Register your exact production redirect URI:

   `https://YOUR-PROJECT.vercel.app/auth.html`

   Use the **SPA** platform, not **Web**. Leave implicit grants disabled. No client secret is used; MSAL uses authorization code flow with PKCE.
4. Under **API permissions**, add Microsoft Graph **delegated** permissions **User.Read** and **Mail.Send**. Do not choose application permissions. If your organization requires administrator approval, ask its administrator to grant consent.
5. Copy the **Application (client) ID** and **Directory (tenant) ID** from Overview. In Letterly → **Email accounts → Microsoft 365**, paste both and select **Save & connect Microsoft**. For a multitenant registration, `organizations` can be used as the tenant value.
6. Sign in with the business account that should send the messages. Choose **Microsoft 365** in the campaign review screen.

Microsoft sends through `POST /v1.0/me/sendMail`. An HTTP 202 response means accepted for processing, not guaranteed delivery. Messages are saved to Sent Items. Exchange Online recipient, rate, anti-abuse, and tenant limits still apply. This app does not bypass them.

If you receive a redirect mismatch, check the exact URI including `/auth.html`, HTTPS, and the hostname. If you receive “Need admin approval,” your administrator must approve the delegated permissions. For a single-tenant registration, use that tenant's ID rather than `organizations`.

## 4. Connect Gmail

1. In Google Cloud Console create/select a project and enable **Gmail API**.
2. Configure OAuth consent. During testing, add the sender as a test user. Google may require app verification for broader distribution.
3. Create an OAuth client with type **Web application**.
4. Add the exact production origin, without a trailing path, under **Authorized JavaScript origins**:

   `https://YOUR-PROJECT.vercel.app`

5. In Letterly → **Email accounts → Gmail**, paste the public client ID and connect. The app requests Gmail sending and email-address access. Choose **Gmail** in the campaign review screen.

## Custom email templates

Upload `.html`, `.htm`, or `.txt` in **Make it personal**. Use `{{name}}`, `{{email}}`, or your CSV headers (lowercased, spaces replaced by underscores). Add the email subject separately. The HTML source can be edited in the message box and previewed for each recipient. Saved templates preserve their format.

An example is included in `dist/examples/thank-you.html` and can also be downloaded from the editor. Recipient values are escaped before being placed in HTML. Active content is stripped and previews run in a sandboxed iframe. Use table layouts and inline styles for email-client compatibility. Remote images may be loaded by the preview or recipient's mail client; local images on your computer are not embedded as attachments.

## Operational notes

- Keep the browser tab open throughout sending. This is foreground mail merge, not a background sending service.
- CSV data and email tokens remain in memory. Client IDs, tenant selection, and saved templates are stored in the browser. No mailbox passwords or client secrets are requested.
- Tokens expire. Reconnect the provider and confirm again to continue with recipients that have not been attempted.
- Sending is sequential. A rate-limit, permission error, or uncertain network response pauses the campaign. Requests are not automatically retried. Export the report and check Sent Items before manually retrying an uncertain delivery.
- `Sent` in the report means the provider accepted the email. Bounces, opens, and final delivery are not tracked.
- Progress does not survive refresh or closing the page. Export the delivery report before leaving. Importing a new CSV starts a new campaign and clears previous results.
- Google and Microsoft each require a one-time app registration for your deployed domain. Neither a Microsoft subscription nor hosting the code automatically configures OAuth.

## Local development and verification

Use Node.js 24.x, then `npm ci`, `npm run build`, and `npm test`. Serve `dist/` with a static server. Register the exact local origin/SPA redirect separately to test real OAuth. Offline tests mock provider responses and never send live email.

## Volunteer and event CSV format

Your CSV can contain these exact headers (column order does not matter):

```csv
Volunteer Name,Location of the event happend,Event name,gmail
Priya Sharma,Chennai,Beach Cleanup,priya@example.com
Arun Kumar,Coimbatore,Tree Planting,arun@example.com
```

The upload screen recognizes these headers automatically. `Location of the event happened`, `Event Location`, `Location`, and `Venue` are also recognized. If your headers differ, use the four column selectors to map volunteer name, email, event name, and event location.

Use these short placeholders in your subject or an uploaded HTML/TXT template:

| CSV value | Placeholder |
| --- | --- |
| Volunteer Name | `{{volunteer_name}}` (also `{{name}}`) |
| Location of the event happend | `{{event_location}}` |
| Event name | `{{event_name}}` |
| gmail | `{{email}}` (also `{{gmail}}`) |

For example: `Dear {{volunteer_name}}, thank you for volunteering at {{event_name}} in {{event_location}}.` Each row produces its own personalized message. Click the field buttons to insert placeholders in the last-focused subject/message field. Other normalized CSV headers are available as field buttons too. A blank value for a field used by your template blocks sending until corrected.

Examples are included in `dist/examples/volunteers.csv`, `dist/examples/volunteer-thank-you.txt`, and `dist/examples/thank-you.html`. This works for both Gmail and Microsoft 365 senders. Existing name/email-only CSVs still work with templates using only those fields.
