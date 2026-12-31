# Workflow automation

## Try a rule locally

1. Start the [development environment](../client/README.md#run-locally) and sign in as a workspace owner or admin. Open [Automations](http://localhost:5173/#/workflows).
2. Select **New rule**, name it **Route invoices** and use the first available order number.
3. Choose **Ticket created**, enter `invoice, refund` as keywords and leave the other conditions set to **Any**.
4. Select an active teammate, choose **Urgent** and enter **1** for the follow-up in minutes. Save the enabled rule.
5. In **All tickets**, copy the customer portal link and open it in another browser profile. Submit a request titled **Missing invoice**.
6. Check the ticket assignment and priority in the staff dashboard. Open **Automations** and **Execution history** to see the matching rule, its version, actions and reminder time.
7. Leave the request active. The assignee should see **Ticket follow-up due** in the notification bell after about a minute plus the polling delay. Open the alert to visit the ticket. Try resolving a second request before the reminder comes due to see a cancellation.

## Matching and actions

Only workspace owners and admins may read or change rules and execution history. Each workspace has 100 numbered positions. Lower numbers run first. A rule can include multiple actions. The first enabled match wins even if all its actions are skipped. Editing a position requires an unused number.

| Trigger | Text searched for keywords |
| --- | --- |
| Ticket created | Subject and description of a staff ticket, customer portal request or chat handoff |
| Customer replied | Newly posted customer or chat reply |
| Ticket reopened | Subject and description when a resolved or closed ticket returns to an active state |

All selected condition types must match. Keywords are literal, case-insensitive substrings. Any one of up to ten keywords can match. An empty list matches any text. Category and sentiment use the ticket classification, including on reply triggers. Priority uses the current ticket value. Internal notes, staff replies and automated changes do not trigger rules.

- **Assignment** only fills an empty assignment. Membership and account status are checked again when the rule runs.
- **Priority** preserves manual selections. On creation and reopening, the new priority sets the work cycle's SLA deadlines from its original start time. A customer reply can change priority without extending the running SLA.
- **Follow-up** schedules a one-time staff inbox reminder in 1 to 43,200 minutes. The current active assignee receives it, with the active workspace owner as fallback. Each matching event can schedule its own reminder. No customer email or message is sent by the reminder.

## Execution history and reliability

History records matched events. It does not copy the ticket body or reply text. **Applied** and **Skipped** describe immediate work. **Scheduled**, **Delivered**, **Cancelled** and **Failed** describe the reminder when one is present. Earlier assignment and priority changes remain in effect if a reminder is cancelled.

The API process checks MongoDB every 15 seconds, processing up to 50 due jobs per scan. On delivery it verifies the rule revision, workspace, ticket status, SLA cycle and recipient. Editing, pausing or deleting a rule invalidates its old reminders. A reminder can show as scheduled until its due-time check. Restoring a workspace or re-enabling a rule does not replay past events. The history view refreshes every 30 seconds while visible.

A worker claims each reminder for two minutes. It retries transient errors up to five attempts and uses the run ID as the notification ID to avoid duplicate inbox entries. Restarting the server resumes saved reminders. The original ticket write, immediate actions and execution record are separate writes on standalone MongoDB. An interruption between them can leave a saved ticket without an action or history entry. Check server logs for interrupted executions. Retrying a customer submission can create a duplicate ticket.

## API and tests

All paths start with `/api/organizations/{organizationId}/workflows`. Use a bearer token and JSON for writes. The [API explorer](http://127.0.0.1:5000/api/docs) lists field types and bounds.

| Method | Suffix | Purpose |
| --- | --- | --- |
| GET | / | List rules by position |
| POST | / | Create a rule using all input fields, null for unused filters or actions and an array for keywords |
| PUT | /{ruleId} | Send the current revision and full replacement rule, including enabled status |
| DELETE | /{ruleId} | Send the current revision in the request body |
| GET | /history?page=1 | Read 15 recent executions per page |

Conflicting positions and stale revisions return HTTP 409. Refresh the list before retrying. Run `npm --prefix server test`, `npm --prefix server run test:db` and `npm --prefix client test` from the project root. The integration suite requires a local MongoDB executable.
