# Step 15 - Ticket conversations

Use Bearer access tokens and application/json in Postman. Set two collection variables with the same active organization ID.

- customerBase = http://localhost:5000/api/customer/organizations/{{organizationId}}/tickets
- staffBase = http://localhost:5000/api/organizations/{{organizationId}}/tickets

Use the port from your server if different. Sign in separately as a customer and as the organization owner.

1. With the customer token, POST {{customerBase}} with {"subject":"Missing receipt","description":"Please resend my receipt."}. Save data.ticket.id as ticketId. GET {{customerBase}} lists your submissions.
2. With the owner token, POST {{staffBase}}/{{ticketId}}/messages with {"body":"Can you confirm the order number?"}.
3. With the customer token, POST {{customerBase}}/{{ticketId}}/messages with {"body":"Order 123."}.
4. With the owner token, POST {{staffBase}}/{{ticketId}}/notes with {"body":"Check the billing queue."}.
5. GET {{staffBase}}/{{ticketId}}/messages?page=1&limit=20 as the owner. Expect three messages, newest first. GET {{customerBase}}/{{ticketId}}/messages as the customer. Expect only two replies. The original description stays on the ticket.

Owners, admins and the assigned agent can reply. All staff with ticket access can add notes. Closed tickets are read-only. Text-only messages accept 1-5000 characters after trimming. Messages with [attachments](ATTACHMENTS.md) may omit the text. Render them as plain text.

Customer access is tied to the submitting account. Staff-created tickets without a requester ID remain staff-only, even when an email matches. Replies are stored in SupportIQ and do not send email or change ticket status.

## Step 16 - Live conversations

Use Socket.IO client 4.x with the same server URL as REST. Open one connection for the active ticket. Use the same JWT as the REST API without the Bearer prefix. Browser origins must match CLIENT_ORIGIN.

```js
import { io } from "socket.io-client";

const socket = io("http://localhost:5000", {
  auth: { token: accessToken, organizationId, ticketId, audience: "customer" },
  autoConnect: false,
});
socket.on("ticket:message", message => console.log(message.id, message.body));
socket.on("connect_error", error => console.warn(error.message));
socket.on("connect", async () => {
  // Fetch REST history on every connection and merge by message ID.
  console.log("Ticket connected");
});
socket.connect();

async function reply(body) {
  if (!socket.connected) throw new Error("Ticket disconnected");
  const result = await socket.timeout(10000).emitWithAck("ticket:reply", { body });
  if (!result.ok) throw new Error(result.code);
  return result.message;
}
```

Use audience "staff" for organization staff. Use ticket:note with the same payload and acknowledgement for internal notes. Every send requires an acknowledgement callback. Staff replies require ticket assignment or manager access. Existing REST posts also trigger ticket:message. The sender receives the event too, so merge by id. After an acknowledgement timeout, check history before retrying to avoid duplicates.

Disconnect on ticket changes and logout. After token expiry, obtain a fresh access token, replace socket.auth.token and reconnect. Membership and sessions are rechecked on send and delivery. Live delivery is local to one server process. MongoDB history remains available after disconnects.

Run the integration test from the server folder with MongoDB on PATH.

```powershell
.\node_modules\.bin\tsx.cmd --import ./test/setup-env.ts --test test/conversation.integration.ts
```
