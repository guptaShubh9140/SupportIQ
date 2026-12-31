# Platform administration

## Open the dashboard locally

1. Start the API and Vite using the [local setup](../client/README.md#run-locally). Register a dedicated test account you control.
2. Check that the server is using the intended local MongoDB database. From the SupportIQ root, replace the sample address with that account's email and run the following command once.

   ```sh
   npm --prefix server run admin:promote -- operator@example.com
   ```

3. Sign in again. Choose **Platform admin** in the sidebar or on the workspace setup screen. You can also open [the local dashboard](http://localhost:5173/#/admin). No workspace membership is required.

The command changes the account's platform role permanently until an operator changes it again. Run it only for a trusted, active account. The HTTP API has no promotion endpoint. Workspace owners and staff have no platform permissions by default. The dashboard does not grant access to ticket conversations or private notes.

## Try a management workflow

Use a second, disposable user in another browser profile. Create a demo workspace under that user.

1. In **Users**, search by name or email. Choose **Suspend**, enter a reason and confirm. Refresh the second browser. Sign-in is blocked while the user is suspended.
2. Reactivate the account. The second user must sign in again because prior sessions stay invalid. Administrators cannot suspend themselves or other platform administrators.
3. In **Workspaces**, find the demo workspace and choose **Archive**. A platform hold prevents the owner from restoring it. Choose **Restore** in Platform admin to remove that hold. Archiving keeps the workspace data.
4. Open **Audit log** to review the four changes. Filter by target type to see who acted, when, why and with what outcome. Keep secrets and customer information out of reasons.

If an open test or live checkout or subscription blocks archiving, have the owner cancel it or schedule cancellation in Billing first. The dashboard only reads subscription information. Archiving does not cancel payments.

## Read the reports

- **Overview** shows current user, workspace and ticket counts across the platform. The 7, 30 and 90 day ranges affect new registrations, new tickets and gross receipts. Each range includes the current partial UTC day.
- **Receipts** sum recorded payments for the configured `BILLING_MODE`. The API uses paise and the UI displays INR. No fees or refunds are deducted. Demo, test and live receipts are kept separate.
- **Monthly plan value** adds the current amounts of active, paid, unexpired subscriptions, including those scheduled to cancel. Future collections may differ. Workspace plan counts include archived workspaces.
- **Subscriptions** lists billing history for the configured mode. Use the plan filter to inspect Pro or Enterprise records.
- **System health** refreshes every 30 seconds while visible. Request counts, latency and cache statistics belong to the current API process and reset on restart. Redis is optional. See [operations](OPERATIONS.md) for readiness checks when the dashboard is unavailable.

## API and audit coverage

Use a super admin bearer token. All paths below start with `/api/admin`. List endpoints accept `page` and `limit` (default 20, maximum 100). See the [API explorer](http://127.0.0.1:5000/api/docs) for request schemas.

| Method and path | Inputs |
| --- | --- |
| GET /overview | Account totals |
| GET /analytics | days of 7, 30 or 90 |
| GET /users | q, status of active or suspended |
| PATCH /users/:userId/status | JSON with active (boolean) and reason |
| GET /workspaces | q, status of active or archived |
| PATCH /workspaces/:organizationId/status | JSON with archived (boolean) and reason |
| GET /subscriptions | plan of pro or enterprise |
| GET /audit | target of user or workspace |
| GET /metrics | Process, database and report cache status |

Status changes require a reason of 5 to 240 characters after trimming. The server records an intent for a valid change against an eligible target, then marks it applied or rejected. A conflict can mean that someone already changed the status. Refresh and check the current state before retrying.

Standalone MongoDB uses separate writes for the intent, status and outcome. After an interruption a pending event may remain even when a change took effect. Check the target and subsequent events before acting. The log excludes reads, CLI promotions, workspace owner actions and requests rejected before the intent was created.

## Local checks

From the project root, run the unit suites and database integration tests. The latter require a local MongoDB executable.

```sh
npm --prefix client test
npm --prefix server test
npm --prefix server run test:db
```
