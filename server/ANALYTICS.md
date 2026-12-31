# Step 20 - Analytics dashboard APIs

The dashboard uses read-only, organization-scoped MongoDB aggregations. Sign in as the active organization's owner or admin. In Postman, choose Bearer Token and set dashboard to http://localhost:5000/api/organizations/{{organizationId}}/analytics.

## Requests

- GET {{dashboard}}/overview
- GET {{dashboard}}/trends?from=2026-04-01&to=2026-04-30
- GET {{dashboard}}/agents?from=2026-04-01&to=2026-04-30

All three accept the same query. Supply both dates in YYYY-MM-DD format, including both endpoints, or omit both for the last 30 UTC calendar days including today. The maximum range is 366 days. Responses include data.period with from, to and timezone. Use the same range for each dashboard panel.

## Overview

The overview selects tickets created in the period and reports their current state. A ticket created last week and resolved today counts as resolved when viewing last week's overview.

- total, unresolved, resolved and unassigned are counts. The resolved total includes closed tickets. Unassigned includes every status.
- resolutionRatePercent is resolved divided by total times 100, rounded to two decimal places. An empty period returns null.
- averageResolutionMinutes measures elapsed time between creation and the latest resolution, including waiting time. resolutionTimeSamples counts the valid durations. Missing or negative durations are excluded. No samples gives null.
- byStatus, byPriority, byCategory and bySentiment include zero counts for missing labels. Tickets without classification are counted under unclassified.

## Daily activity

Each data.daily entry contains date, created and resolved. Days with no activity contain zeros. Resolutions are grouped by resolution date, including older tickets completed within the period. Closing does not count as another resolution.

## Agent performance

Each data.agents entry contains userId, name, assigned, unresolved, resolved and averageResolutionMinutes. The report includes staff with assignments or resolutions during the respective selection.

- assigned and unresolved describe the current workload for tickets created in the period.
- resolved and averageResolutionMinutes credit the staff member who resolved a ticket during the period. These may include tickets created earlier. Do not divide these resolutions by assigned to calculate a rate.
- unattributedResolutions counts tickets resolved in the period without a recorded resolver. Step 20 records resolvedBy going forward. Reassigning or closing a resolved ticket preserves that credit.

## Step 28 - Attention counts and matching tickets

The overview now includes three overlapping counts under `attention`. The ticket list endpoint uses the same MongoDB filters and inclusive UTC creation window. Owners and admins can open a segment with `GET {{dashboard}}/tickets?from=2026-04-01&to=2026-04-30&group=review&page=1`.

| group | value | Selection |
| --- | --- | --- |
| urgentUnassigned | Omit | High or urgent priority, no assignee, unresolved |
| negativeActive | Omit | Negative sentiment, unresolved |
| review | Omit | Classification flagged for review at any status |
| category | Category or unclassified | Current category |
| sentiment | Sentiment or unclassified | Current sentiment |
| priority | low, medium, high or urgent | Current working priority |

Unresolved includes open, pending and in-progress tickets. Rows contain only id, subject, createdAt, priority and status. Pages contain up to ten tickets in descending creation order with ID as the tie breaker. A missing label matches unclassified. Combined filters and unsupported values are rejected.

## Reporting limits

Reports read the current ticket records. Reopening clears resolvedBy and resolvedAt, so any earlier resolution disappears from the reports. Resolving again records the latest resolver and time. An immutable timeline would require a separate ticket event history.

## Verification

Run npm run build and npm test in the server folder. With mongod on PATH, use the following PowerShell command for the analytics and ticket integration tests.

```powershell
.\node_modules\.bin\tsx.cmd --import ./test/setup-env.ts --test --test-concurrency=1 test/analytics.integration.ts test/ticket.integration.ts
```
