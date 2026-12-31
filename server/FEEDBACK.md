# Customer satisfaction and feedback

## Try it locally

1. Follow the [development setup](../client/README.md#run-locally). As a workspace owner, open **All tickets** and copy the **Customer portal** link.
2. Open that link in a second browser profile. Register or sign in as a separate customer and use **New request**.
3. In the staff browser, open the ticket and choose **Edit ticket**. Set its status to **Resolved** and save. An assigned agent can also use **Change status**.
4. In the customer browser, open the resolved request. Select one to five stars, optionally add a comment and choose **Submit feedback**. Reload the request to see the saved rating.
5. In the workspace, choose **Analytics** and then **Customer satisfaction**. Select a date range. Open a recent feedback entry to inspect its ticket.

## Who can do what

- Only the authenticated requester linked to a ticket can submit feedback. Anonymous widget visitors and email-only tickets have no account link. A matching email alone does not grant access.
- A request must be resolved or closed. Customers cannot rate their own resolutions. Each ticket accepts one final rating. A conditional write checks ownership, version, status and the absence of feedback to prevent two submissions winning a race.
- The score is credited to the person who resolved the request when the rating was submitted. Reopening, reassigning or resolving the ticket again preserves the rating and its original attribution. A missing resolver is grouped as unattributed.
- Workspace owners and admins can read the report. It includes links to tickets, so feedback is identifiable. The ordinary staff ticket response excludes feedback. The customer sees their own receipt without internal sentiment labels or resolver IDs.
- Live updates send the ticket ID so the dashboard can reload the authorized report. Feedback is stored with the ticket and excluded from the shared report cache.

## How to interpret the numbers

CSAT = 100 x (ratings of 4 or 5) / (all ratings). For ratings of 5, 4 and 2 the score is 66.7% and the average rating is 3.67 out of 5. Each agent's percentage uses their own response count. The overall score counts individual ratings equally.

Reports use the date of feedback submission in UTC. A blank day has no ratings. A score of 0% means ratings were received and none were 4 or 5. The report shows sample sizes because a single rating can move a small sample substantially.

Comment sentiment is estimated locally using TF-IDF and a weighted nearest-neighbor classifier. English examples cover common support phrases and negations. Ambiguous or unfamiliar text can be flagged for review. Sarcasm, mixed opinions and other languages can be misclassified. Empty comments do not enter sentiment counts. Sentiment does not affect CSAT, and comments are not sent to an external AI provider.

## HTTP API

Both endpoints require a bearer access token. See the [local API explorer](http://127.0.0.1:5000/api/docs).

- `POST /api/customer/organizations/{organizationId}/tickets/{ticketId}/feedback` accepts JSON with an integer `rating` from 1 through 5 and an optional `comment` of up to 1,000 characters. Returns 201 and the customer's receipt. Invalid input returns 400, unavailable tickets return 404 and duplicate or ineligible submissions return 409.
- `GET /api/organizations/{organizationId}/analytics/feedback` accepts optional `from` and `to` dates together (YYYY-MM-DD, inclusive, up to 366 days). The API defaults to 30 days. The dashboard initially uses its 14-day reporting period. The `page` parameter starts at 1 and selects ten recent responses at a time. Aggregates cover the full date range across all pages.

## Tests

From the SupportIQ root, run `npm --prefix client test`, `npm --prefix server test` and `npm --prefix server run test:db`. Database tests require a local MongoDB executable and use disposable data.
