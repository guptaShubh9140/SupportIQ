# Step 31 - Email notifications

## Try it locally

Start MongoDB, the API and the React app as usual. Email previews use the existing MongoDB connection. Leave `EMAIL_MODE=preview` in the backend environment or omit it.

1. Submit a request in the customer portal. Open **Notifications > Email** from the bell. Look for the receipt and select it to reopen the ticket.
2. In a separate staff session, assign the ticket to an agent and send a public reply. The agent gets an assignment alert and the customer gets the reply alert. A private note produces no email.
3. Toggle **Generate previews** off and reload. The preference is saved independently for each account, workspace and audience. Existing previews remain available. In-app notifications continue normally.

The panel lists the eight most recent messages for the current mode. Queued entries refresh automatically. Use the refresh button to check for new entries. Preview mode never contacts an email provider.

## Workflows

| Event | Recipients |
| --- | --- |
| Customer submission | The submitting account receives a receipt |
| New ticket | Owner and active staff except the creator. An initial assignee gets the assignment message in place of the new ticket message |
| Reassignment | The new assignee unless they assigned it to themselves |
| Customer reply | The assigned staff member, or active staff for an unassigned ticket |
| Public staff reply | The linked requester |
| Status change | Linked requester and current assignee, excluding the actor |
| Overdue first reply or resolution | Owner, admins and the assigned agent |

Files sent as public replies trigger the usual reply alert. Mail contains a reference, a short event description and an authenticated link. Ticket subjects, descriptions, message bodies, notes, files and participant names are excluded. The requester email typed into a staff-created ticket never grants access or triggers customer mail.

## Live delivery

Use a sender on your verified Resend domain. Configure the following in the private server environment, set the correct public frontend origin and restart the server. Never add credentials to Vite variables or source control.

```dotenv
EMAIL_MODE=resend
EMAIL_FROM=support@example.org
RESEND_API_KEY=
CLIENT_ORIGIN=https://support.example.org
```

In the bell, choose **Email > Send verification code**. Enter the six-digit code from your account inbox and choose **Verify and enable**. Verification lasts for the account, while live opt-in is specific to this workspace and audience. Already verified users can enable mail directly. Preview preferences never grant consent for external email. Disable the checkbox to stop future alerts. Set `EMAIL_MODE=off` and restart to pause all processing and stop recording new email jobs.

Verification requests go directly to the provider for immediate feedback. A code expires after ten minutes, allows five attempts and can be replaced once per minute. Only a digest is stored. No API accepts a custom destination address.

## Delivery behavior

The API records MongoDB jobs after saving the bell notifications. The customer receipt uses the ticket ID and each other job uses its notification ID. Retrying a pending SLA notification reuses the same job. Ordinary ticket changes and email enqueueing are separate writes on standalone MongoDB. If queue insertion fails, the ticket stays saved and the server logs the failure. There is no transaction across those writes.

The API process runs the worker. It claims a job for 60 seconds, checks current permissions, preferences, SLA cycle and ticket ownership, then renders HTML and plain text. It skips stale assignments, superseded statuses and expired alerts. The worker sends one request per recipient and uses a stable provider idempotency key. It retries temporary failures after 15, 30, 60 and 120 seconds. A permanent rejection or fifth failed attempt marks the job failed.

Only jobs for the active mode run. Jobs over 23 hours old are skipped when claimed. Job records expire after 30 days. Accepted means the provider acknowledged the request. Inbox delivery, bounces and opens are not tracked.

## REST and tests

The authenticated base path is `/api/notifications/:organizationId/:audience`. Use `staff` or `customer` as the audience.

- GET `/email` returns the mode, verification status, preference and recent activity.
- POST `/email/code` accepts an empty JSON object in live mode.
- PATCH `/email` accepts `{"enabled":true,"code":"123456"}` on first verification or `{"enabled":false}` to disable.

From the server directory run `npm test`, `npm run build` and `npm run test:db`. The database suite needs mongod on PATH. The email integration test uses a disposable database and simulated provider responses. It sends no real email.
