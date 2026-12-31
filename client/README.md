# SupportIQ client

Use Node.js 22.19 or newer in the Node 22 line. On a fresh checkout, run `npm ci` once in both `server` and `client`. For a new server configuration, copy `server/.env.example` to `server/.env`, run `npm run secret:generate` from `server` and set `JWT_ACCESS_SECRET` there. Keep an existing configuration intact.

## Portfolio demo

Open the repository root in VS Code and use **Terminal > Run Task > SupportIQ: Start portfolio demo**. See the [demo guide](../docs/DEMO.md) for role switching and the local database requirements. The standard development app uses the public landing page at the root and sign-in at `#/login`.

## Run locally

Use separate terminals starting from the SupportIQ project root.

1. If using the default local database and MongoDB is stopped, run `npm --prefix server run db:local`. It needs mongod on PATH.
2. Run `npm --prefix server run dev` and wait for the database connection.
3. Run `npm --prefix client run dev`. Open [Sign in](http://localhost:5173/#/login) or [Create account](http://localhost:5173/#/register). Use localhost so the browser origin matches CLIENT_ORIGIN.

## Workflow automation

Open **Automations** as an owner or admin. Follow the [one-minute reminder demo](../server/WORKFLOWS.md) to test routing with a customer request.

## Customer satisfaction

Follow the [two-browser walkthrough](../server/FEEDBACK.md) to submit a rating and explore the satisfaction report in Analytics.

## Platform administration

See the [operator guide](../server/PLATFORM.md) for local setup. A signed-in super admin can open [Platform admin](http://localhost:5173/#/admin) from the sidebar or workspace setup screen.

## Authentication

Registration requires a name, email address and matching passwords. Use at least 12 characters and at most 72 UTF-8 bytes. The confirmation field stays on the client. On success the sign-in form opens with the registered email filled in.

The dashboard requires a session. The Help Center is public. Sign out through the dashboard profile menu. The access token stays in React memory. The server sets an HttpOnly refresh cookie, which the client uses on reload and before token expiry. An initial 401 from /api/auth/refresh is expected without a valid cookie.

Vite forwards /api and /socket.io to http://127.0.0.1:5000. Production hosting needs equivalent routing and a matching client origin. Keep server credentials out of the client.

## Organizations and workspaces

One workspace represents one organization. Sign in and choose Create new or Join existing. Use the workspace switcher above Overview to change teams. The [Workspaces page](http://localhost:5173/#/workspaces) lists organizations you own or have joined. Owners can edit names and descriptions, archive a workspace or restore it. A workspace ID (slug) is permanent.

The [Team page](http://localhost:5173/#/team) uses live membership data. To invite someone, choose Invite member, enter the email and role, and copy the code before closing the dialog. Share the code privately. SupportIQ does not send an email. The recipient must sign in with the invited email and use Join existing or Workspaces > Join workspace. Codes expire after seven days and work once. Revoke an outstanding invitation and create a new one if the code is lost.

| Role | Tickets | Team and analytics | Manage agents | Manage admins and change roles | Edit, archive and restore |
| --- | --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes | Yes |
| Admin | Yes | Yes | Yes | No | No |
| Agent | Yes | No | No | No | No |

Workspace roles are separate from platform roles. Express checks authorization for every workspace request. The client remembers the last workspace ID per user in local storage, validates it against the current list, and refreshes that list on window focus. Archived workspaces appear only for their owner. The client keeps invitation codes out of URLs and browser storage.

## Scripts

- npm run dev starts the development server.
- npm test runs the authentication, workspace and ticket checks without a database.
- npm run typecheck checks TypeScript without writing files.
- npm run build type-checks and creates the production bundle in dist.
- npm run preview serves an existing build for local inspection.

## Project structure

- src/main.tsx mounts React and imports Inter and the global stylesheet.
- src/index.css loads Tailwind CSS v4, defines theme colors and adds the illustration layout.
- src/workspaces contains workspace selection, API requests, onboarding, member actions and role-based UI rules.
- src/auth contains both account forms, validation, API calls and session management.
- src/App.tsx selects the account pages, dashboard or help center by URL hash. Dashboard navigation supports browser back and forward without server rewrites.
- src/components/ui.tsx contains shared buttons, cards, avatars, selects, popovers and the modal used for dialogs and the mobile drawer.
- src/dashboard/Dashboard.tsx composes navigation, settings, notifications and pages. Use Ctrl+K or Cmd+K to search tickets.
- src/dashboard/Tickets.tsx contains the ticket list, filters, search and customer directory. TicketEditor.tsx contains the create and edit forms. Reports.tsx draws the summary cards and charts.
- src/dashboard/data.ts contains ticket types, action rules and query helpers. ticketApi.ts connects to the current workspace. TicketInbox.tsx displays recent notifications. dashboard.css contains the layout and light/dark color tokens.
- src/HelpCenter.tsx contains the help center at /#/help. Press / to focus search, Enter to open the first search result and Escape to close an article.
- src/guides.ts contains local help articles. Bookmarks stay in the current browser.
- public contains the logo and original SVG illustrations.

Tailwind runs through @tailwindcss/vite in vite.config.ts. Add utilities to className in TSX. Use complete class names so Tailwind can detect them.

## Ticket management

Open [All tickets](http://localhost:5173/#/tickets) after creating or joining a workspace. A new workspace starts with an empty queue. Use New ticket to enter the customer email, subject and description. Auto (AI) uses the server classifier to choose a priority. A manual priority overrides the suggestion. The classification, sentiment and review flag appear when you open a ticket.

- Owners and admins can assign active teammates, edit details and priority, and unassign tickets. A linked customer email stays read-only.
- Agents can claim unresolved, unassigned tickets and change the status of their own tickets. Resolve a ticket before closing it. Only an owner or admin can reopen a closed ticket.
- Use the search field or Ctrl+K to find text in the subject, description or email. Prefix a short ticket ID with #. Short IDs display the last six hexadecimal characters. The API uses full IDs for reads and updates.
- All tickets includes completed work. My tickets, Unassigned and High priority include only open, in-progress or pending work. High priority includes urgent tickets. The server filters and paginates results in groups of ten.
- The Customers page groups workspace tickets by email and opens the most recently updated ticket. The Overview and Analytics pages show reports based on UTC dates. The date selector affects reports only.
- The staff and customer bells each show the latest eight alerts in their own inbox. Opening an alert marks it read and opens its ticket. Read all covers all pages of that inbox.

Ticket edits persist through the API and MongoDB. Help Center bookmarks stay in local storage.

## Step 26 - Ticket conversations

Open a ticket from the queue, search, a customer record or a notification. The URL includes both the workspace and ticket IDs. Edit ticket, Claim ticket and Change status follow the workspace role. The original description appears above the chronological thread. Load older messages retrieves the next 20 records. Refresh conversation also updates status and assignment.

1. In All tickets, copy the Customer portal link. Open it in a private browser window and register or sign in as a separate customer. No team invitation is required.
2. Choose New request and submit an issue. The portal shows the signed-in customer's submissions in this workspace. In the staff window, watch the new request appear in All tickets and open it.
3. Write a reply, switch to Internal note and add a staff-only update. The reply draft stays separate. Check that the customer cannot see the note even after a page reload.
4. Switch back to Reply. Choose a tone, use Suggest reply and review the preview. Insert or append the draft, edit it and send it. The default local template works offline from the AI provider. An OpenAI draft requires the server provider configuration. The suggestion service excludes private notes.
5. Reply as the customer and check the live update on the staff side. If the socket is offline, use Refresh conversation. Closing the ticket makes the thread read-only.

Owners, admins and the assigned agent can reply. All staff with ticket access can add notes. Each message accepts up to 5,000 characters. Unsent drafts stay in memory only for the open ticket. Replies stay in SupportIQ and do not send email. Staff-created tickets with only an email have no linked customer and remain staff-only.

## Step 27 - Live notifications and dashboard updates

The bell shows an unread count and the connection state. Open the same account in two tabs to try the following checks.

1. Leave Overview open in one staff tab and filter All tickets in the other. Submit a matching request from a separate customer session. Both tabs should show the new alert. The metrics, charts, recent tickets and matching queue should refresh without clearing filters.
2. Open the alert in one tab. Both tabs should update the unread count. Use Read all to clear all pages. Dismissing a temporary alert leaves it unread.
3. Have an agent claim the ticket. The assignment and sidebar counts should change for other staff. Staff-only edits and private notes should leave the customer's bell unchanged.
4. Change the status or send a public reply. The linked customer can open the alert from the portal. Unlinked tickets have no customer delivery.
5. Disconnect and reconnect one browser session. The bell should return to Live and retrieve the current inbox. While reconnecting, visible tabs check for changes over HTTP every 30 seconds.

The client groups rapid ticket changes before reloading active views. Socket.IO uses the existing /socket.io proxy and the /notifications namespace. Live delivery assumes one running backend process. This feature provides in-app alerts only.

## Step 28 - AI insights and analytics

Open [Analytics](http://localhost:5173/#/reports) as a workspace owner or admin. Select 7, 14, 30 or 90 UTC calendar days. The comparison uses the immediately preceding period of the same length.

- AI insights use the existing local English classifier. The summary reports the largest increase in category count when a classified baseline exists, otherwise it identifies the leading category or a tie. Recommendations follow fixed rules. Review predicted sentiment and categories before acting on them.
- The three checks count unresolved high or urgent tickets with no assignee, unresolved tickets with negative sentiment, and classifications flagged for review at any status. A ticket can match several checks. Open a count or a category, sentiment or priority label to see matching tickets, then choose a ticket to open its conversation.
- The category bars show share of all tickets created during the selected period. The signed numbers are changes in count. Ticket priority includes manual decisions. Older tickets without AI results appear as unclassified.
- Team performance can be sorted by assignments, unresolved work or completions. Assignment figures use the current assignee of tickets created in the period. Resolution figures credit the resolver and use the resolution date, including earlier requests.
- Export CSV downloads current and previous totals, daily activity and team metrics, including staff display names. The export omits ticket subjects, descriptions, customer emails, notes and IDs. Missing durations or rates use blank values.

The dashboard refreshes after ticket changes and reconnection. For a quick check, submit a request through the customer portal while keeping Analytics open in another browser session.

## Step 29 - SLA management

Open Settings > SLA policy to see first reply and resolution targets. Owners and admins can change these values for new and reopened tickets. Agents can view them. On a ticket, SLA deadlines shows the current cycle and any breaches. On All tickets, use Escalated to show active tickets that have triggered alerts. The clock runs continuously, including time spent pending.

The server runs a background check every 30 seconds by default. For BullMQ setup, retry behavior and the default deadlines, see [SLA.md](../server/SLA.md).

## Step 30 - Ticket attachments

In a conversation, use Attach files to add screenshots, PDFs or text files. Use the eye icon to preview an image and the download button to save a file. Reply and internal note drafts are separate. Customers can access only files in replies on their own tickets.

MongoDB storage works by default. For Cloudinary setup, file limits and API tests, see [ATTACHMENTS.md](../server/ATTACHMENTS.md).

## Step 31 - Email notifications

Open the notification bell and choose Email. Use Generate previews for local checks and select a recent message to open its ticket. Staff and customer preferences are separate. For live delivery and verification, see [EMAIL.md](../server/EMAIL.md).

## Step 32 - Knowledge base

Open Knowledge base to search published support guides. Owners and admins can write or import TXT and Markdown articles. Ask a question and expand the matching passages, or use Suggest reply on an open ticket. See [KNOWLEDGE.md](../server/KNOWLEDGE.md) for a demo, AI settings and retrieval limits.

## Step 33 - Support chatbot

Use Knowledge base > Chat widget as an owner or admin. Approve individual published articles for public chat and enable the launcher. Test a guest chat, use the customer portal, or copy the script to another website. See [CHAT.md](../server/CHAT.md) for the setup, privacy boundaries and handoff demo.

## Step 34 - Workspace billing

Sign in as an owner and open Billing. Choose Pro, activate the demo, try a question in Knowledge base and return to Billing to check usage. Cancel the demo to restore Free limits. The local demo uses simulated payments. For Razorpay test mode, webhook configuration and plan limits, see [BILLING.md](../server/BILLING.md).

## Verification

From the client folder, run `npm test` and `npm run build`. From the server folder, run `npm test` and `npm run build`. To test the ticket routes with a disposable local database, run `node --import tsx --import ./test/setup-env.ts --test test/ticket.integration.ts test/conversation.integration.ts test/analytics.integration.ts` from the server folder with mongod on PATH.
