# Step 29 - Service level agreements

Open Settings > SLA policy. Each workspace has its own targets in minutes. Owners and admins can edit them. Agents have read-only access.

| Priority at opening | First public staff reply | Resolution |
| --- | ---: | ---: |
| Urgent | 15 minutes | 4 hours |
| High | 1 hour | 8 hours |
| Medium | 4 hours | 24 hours |
| Low | 8 hours | 48 hours |

The clock runs continuously, including pending time, nights and weekends. A ticket snapshots the current targets when created or reopened. Priority and policy changes leave running deadlines intact. Older tickets without a snapshot stay unchanged until reopened. Reopening starts a new cycle and retains earlier inbox alerts.

Only a public staff reply completes the first reply target. Customer messages, internal notes and AI drafts leave it running. Resolving or closing stops outstanding clocks. A reply or resolution after its deadline displays Late. The worker escalates outstanding targets on active tickets when it scans. Targets completed between scans can be late without generating an alert. Archiving pauses scans for the workspace, and restoring it allows checks against the original deadlines.

Escalation adds a staff inbox alert for the owner, active admins and active assigned agent. It leaves the priority, assignment and customer inbox untouched. Each recipient gets at most one notification per cycle and milestone. Ticket details show both deadlines and escalation times. All tickets > Escalated filters unresolved tickets that have been escalated in the current cycle.

## Background processing

Run the API as usual with npm run dev or build it with npm run build and run npm start. The worker runs inside that process to share the in-process Socket.IO event stream.

- Without REDIS_URL the worker scans MongoDB at startup and every SLA_SCAN_MS (default 30000). MongoDB stores deadlines and pending deliveries across restarts.
- For BullMQ, set REDIS_URL in server/.env to an accessible Redis instance such as redis://127.0.0.1:6379. Use rediss:// for TLS. Use an isolated SLA_QUEUE name for each environment and database. Restart the API after changing settings. No user data goes into the scheduled scan job.
- The recurring BullMQ job retries three total attempts with exponential backoff. The local watchdog takes over when a successful scan has been missing for two intervals. Atomic milestone updates, durable pending flags and a unique recipient/alert index protect retries and concurrent scans.
- Live Socket.IO delivery assumes one API instance. In a multi-instance deployment, add a shared event transport before relying on immediate delivery to all connected browsers. Stored alerts still load through the inbox API.

## API

Send a Bearer access token to /api/organizations/{organizationId}/sla. GET returns the current policy. PUT accepts a complete policy with integer minute targets between 1 and 43200. First reply must be no later than resolution.

```json
{
  "urgent": { "reply": 15, "resolution": 240 },
  "high": { "reply": 60, "resolution": 480 },
  "medium": { "reply": 240, "resolution": 1440 },
  "low": { "reply": 480, "resolution": 2880 }
}
```

GET /api/organizations/{organizationId}/tickets?sla=escalated combines with existing search and queue filters. Staff notifications use sla_reply and sla_resolution. SLA metadata is omitted from customer ticket summaries.

## Verification

Run npm test from server. With mongod on PATH, run the following from server for the database checks.

```powershell
node --import tsx --import ./test/setup-env.ts --test test/sla.integration.ts
```

To exercise the worker end to end in a disposable workspace, set the urgent targets to 1 and 2 minutes. Open an urgent ticket and leave it unanswered. Allow one scan interval after each target for an alert. Check the staff bell, filter by Escalated and confirm the customer portal has no escalation. Resolve, reopen and send a staff reply to check the next cycle.
