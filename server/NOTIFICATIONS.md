# Step 17 - Notification inbox

Each inbox belongs to one signed-in user in one organization and one audience (staff or customer). The server derives the recipient from the JWT. Customers receive alerts only for tickets linked to their account.

| Trigger | Recipients, excluding the actor |
| --- | --- |
| New ticket | Owner and active admins and agents |
| Assignment change | New assignee |
| Customer reply | Assigned staff member, or the team if unassigned |
| Staff reply | Linked customer |
| Status change | Linked customer and assigned staff member |
| SLA deadline missed | Owner, active admins and assigned agent |

The SLA worker emits sla_reply or sla_resolution once per ticket cycle, milestone and recipient. See [SLA.md](SLA.md).

Internal notes do not trigger alerts. No message bodies or requester emails are copied into notifications.

## Postman

Use Bearer authentication. Set inbox to http://localhost:5000/api/notifications/{{organizationId}}/staff or replace staff with customer.

- GET {{inbox}}?page=1&limit=20 returns notifications newest first, pagination and unreadCount.
- GET {{inbox}}/unread-count returns unreadCount.
- PATCH {{inbox}}/{{notificationId}}/read marks one item as read. Repeating it preserves readAt.
- PATCH {{inbox}}/read-all marks all unread items in that inbox, across pages.

## Live client

```js
import { io } from "socket.io-client";

const bell = io("http://localhost:5000/notifications", {
  auth: { token: accessToken, organizationId, audience: "staff" },
  autoConnect: false,
});
bell.on("notification:update", ({ action, notification, unreadCount }) => {
  console.log(action, notification, unreadCount);
});
bell.connect();
```

Use the token without the Bearer prefix. Replace the displayed count with unreadCount on every event. On sync or read-all, reload the visible page through REST. On new or read, merge the notification by id or reload the page. Disconnect on logout and when switching organizations. Reconnect with a fresh token after expiration.

## Step 27 - Shared ticket views

The same authenticated /notifications namespace emits `ticket:changed` with only `{ ticketId }`. After a ticket is saved, staff in the workspace receive the signal even if the edit creates no personal alert. A customer receives it only for their linked submission on creation or when the subject, description or status changes. Replies and notes use the separate conversation channel. Private notes generate no inbox or dashboard events.

The server checks the session and inbox access before each delivery. Clients should reload the affected views through the authorized HTTP routes, refresh all visible data after a sync and disconnect on session or workspace changes.

Live delivery runs within a single server process. Notifications are written after the ticket or message succeeds. A failed notification write is logged and does not undo the original action. There is no automatic retry queue.
