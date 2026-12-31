import { env } from "../src/config/env.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { io, type Socket } from "socket.io-client";
import { attachRealtime } from "../src/realtime.js";
import { initializeTicketMessageModel } from "../src/models/ticket-message.model.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeMembershipModel, OrganizationMembership } from "../src/models/organization-membership.model.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { initializeTicketModel } from "../src/models/ticket.model.js";
import { initializeUserModel, createUser } from "../src/models/user.model.js";
import { loginUser } from "../src/services/auth.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("conversation privacy, permissions, live notifications and inbox isolation", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  await initializeTicketModel();
  await initializeNotificationModel();
  await initializeTicketMessageModel();
  async function account(name: string) {
    const input = { name, email: name + "@example.org", password: "sample-password-123" };
    const user = await createUser(input);
    const { data } = await loginUser({ email: user.email, password: input.password });
    return { id: user.id as string, token: data.accessToken, email: user.email };
  }
  const owner = await account("owner");
  const admin = await account("admin");
  const alice = await account("alice");
  const bob = await account("bob");
  const org = await Organization.create({ ownerId: owner.id, name: "First", slug: "first" });
  const other = await Organization.create({ ownerId: owner.id, name: "Second", slug: "second" });
  for (const user of [alice, bob, admin]) {
    await OrganizationMembership.create({ organizationId: org._id, userId: user.id, email: user.email,
      role: user === admin ? "admin" : "agent", status: "active", invitedBy: owner.id });
  }
  const server = app.listen(0, "127.0.0.1");
  const realtime = attachRealtime(server);
  t.after(async () => { await realtime.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/organizations/`;
  const request = (user: typeof owner | null, path = "", body?: unknown, tenant = org.id, method = body ? "PATCH" : "GET") =>
    fetch(base + tenant + "/tickets" + path, {
      method, headers: { ...(user && { authorization: "Bearer " + user.token }), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  async function check(promise: Promise<Response>, status = 200) {
    const response = await promise;
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.equal(json.success, status < 400);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return json.data;
  }

  const sam = await account("sam");
  const pat = await account("pat");
  const portal = (user: typeof owner, path = "", body?: unknown, tenant = org.id) =>
    fetch(base.replace("/api/", "/api/customer/") + tenant + "/tickets" + path, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const input = { subject: "Invoice", description: "Missing receipt" };
  const legacy = await check(request(owner, "", { ...input, requesterEmail: sam.email }, org.id, "POST"), 201);
  await check(portal(sam, "/" + legacy.ticket.id + "/messages"), 404);
  await check(portal(sam, "", { ...input, requesterId: pat.id }), 400);
  const inbox = (user: typeof owner, audience: string, suffix = "", tenant = org.id) =>
    fetch(new URL(base).origin + "/api/notifications/" + tenant + "/" + audience + suffix, {
      method: suffix.endsWith("read") || suffix === "/read-all" ? "PATCH" : "GET",
      headers: { authorization: "Bearer " + user.token },
    });
  function bell(user: typeof owner, audience: string) {
    const socket = io(new URL(base).origin + "/notifications", {
      auth: { token: user.token, organizationId: org.id, audience },
      transports: ["websocket"], forceNew: true, reconnection: false, autoConnect: false,
    });
    t.after(() => { socket.disconnect(); });
    return socket;
  }
  function update(socket: Socket) {
    return new Promise<{ action: string; unreadCount: number; notification?: { id: string; kind: string } }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Notification timeout")), 15000);
      socket.once("notification:update", data => { clearTimeout(timer); resolve(data); });
    });
  }
  const tabs = [bell(owner, "staff"), bell(owner, "staff")];
  const sync = Promise.all(tabs.map(update));
  tabs.forEach(tab => tab.connect());
  for (const value of await sync) assert.deepEqual(value, { action: "sync", unreadCount: 0 });
  const customerBell = bell(sam, "customer");
  const unrelated = bell(pat, "customer");
  const staffBell = bell(bob, "staff");
  const otherWorkspace = bell(owner, "staff");
  otherWorkspace.auth = { token: owner.token, audience: "staff", organizationId: other.id };
  const customerChanges: unknown[] = [];
  const unexpected: unknown[] = [];
  customerBell.on("ticket:changed", event => customerChanges.push(event));
  for (const socket of [unrelated, otherWorkspace]) socket.on("ticket:changed", event => unexpected.push(event));
  for (const socket of [customerBell, unrelated, staffBell, otherWorkspace]) {
    const ready = update(socket);
    socket.connect();
    await ready;
  }
  const created = waitFor(tabs[0]!, "ticket:changed");
  const news = Promise.all(tabs.map(update));
  const { ticket } = await check(portal(sam, "", input), 201);
  const alerts = await news;
  assert.deepEqual(await created, [{ ticketId: ticket.id }]);
  assert.equal(ticket.classification, undefined);
  const stored = (await check(request(owner, "/" + ticket.id))).ticket;
  assert.equal(stored.classification.category, "billing");
  assert.equal(stored.prioritySource, "model");
  assert.equal(alerts[0].notification?.kind, "created");
  assert.equal(alerts[0].unreadCount, 1);
  assert.deepEqual(alerts[0], alerts[1]);
  const readPath = "/" + alerts[0].notification!.id + "/read";
  await check(inbox(alice, "staff", readPath), 404);
  await check(inbox(owner, "staff", readPath, other.id), 404);
  await check(inbox(sam, "staff"), 404);
  const reads = Promise.all(tabs.map(update));
  const marked = await check(inbox(owner, "staff", readPath));
  for (const value of await reads) {
    assert.equal(value.action, "read");
    assert.equal(value.unreadCount, 0);
  }
  assert.equal((await check(inbox(owner, "staff", readPath))).notification.readAt, marked.notification.readAt);
  const priorityChange = waitFor(tabs[0]!, "ticket:changed");
  await check(request(owner, "/" + ticket.id, { priority: "high" }));
  assert.deepEqual(await priorityChange, [{ ticketId: ticket.id }]);
  assert.equal((await check(inbox(owner, "staff"))).unreadCount, 0);
  await check(request(owner, "/" + ticket.id, { assigneeId: alice.id }));
  const assigned = await check(inbox(alice, "staff", "?limit=1"));
  assert.equal(assigned.notifications[0].kind, "assigned");
  assert.equal(assigned.pagination.total, 3);
  await check(request(owner, "/" + ticket.id, { assigneeId: null }));
  const path = "/" + ticket.id;
  assert.deepEqual((await check(portal(sam, path))).ticket, ticket);
  assert.deepEqual(Object.keys(ticket).sort(), ["createdAt", "description", "id", "status", "subject"]);
  await check(portal(pat, path), 404);
  await check(portal(sam, path, undefined, other.id), 404);
  await check(portal(sam, "/" + legacy.ticket.id), 404);
  const messages = path + "/messages";
  const body = { body: "  Please help  " };
  assert.equal((await check(portal(sam))).pagination.total, 1);
  assert.equal((await check(portal(pat))).pagination.total, 0);
  await check(request(null, messages), 401);
  await check(request(sam, messages), 404);
  await check(request(owner, messages, undefined, other.id), 404);
  await check(request(owner, path, { requesterEmail: pat.email }), 409);
  await check(portal(pat, messages), 404);
  await check(portal(pat, messages, body), 404);
  await check(portal(sam, messages, undefined, other.id), 404);
  await check(portal(sam, messages, { ...body, kind: "note" }), 400);
  await check(portal(sam, messages, { body: " " }), 400);
  await check(portal(sam, messages + "?limit=0"), 400);
  const reply = await check(portal(sam, messages, body), 201);
  assert.equal(reply.message.body, "Please help");
  assert.equal(reply.message.sender, "customer");
  await check(request(bob, messages, body, org.id, "POST"), 403);
  await check(request(alice, path, { assigneeId: alice.id }));
  await check(request(alice, messages, { body: "Checking" }, org.id, "POST"), 201);
  await check(request(bob, path + "/notes", { body: "Private" }, org.id, "POST"), 201);
  const suggestionPath = path + "/suggest-reply";
  const suggest = (user: typeof owner | null, options: unknown = {}, tenant = org.id) =>
    request(user, suggestionPath, options, tenant, "POST");
  await check(suggest(null), 401);
  await check(suggest(sam), 404);
  await check(suggest(owner, {}, other.id), 404);
  await check(suggest(bob), 403);
  await check(suggest(alice, { includeNotes: true }), 400);
  await check(suggest(alice, { tone: "anything" }), 400);
  const local = await check(suggest(alice, { tone: "friendly" }));
  assert.equal(local.suggestion.source, "template");
  assert.equal(local.suggestion.requiresReview, true);
  assert.match(local.suggestion.body, /billing/);

  // Exercise the full HTTP route with a fake provider. Reject all outbound traffic except the mock.
  const originalFetch = globalThis.fetch;
  let sentContext = "";
  const previous = { REPLY_PROVIDER: env.REPLY_PROVIDER, OPENAI_API_KEY: env.OPENAI_API_KEY };
  try {
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith(new URL(base).origin + "/")) return originalFetch(url, init);
      if (String(url) !== "https://api.openai.com/v1/responses") throw new Error("Unexpected URL");
      sentContext = JSON.parse(String(init?.body)).input;
      return Response.json({ status: "completed", output: [{
        type: "message", role: "assistant", content: [{ type: "output_text", text: "Suggested reply only" }],
      }] });
    };
    env.REPLY_PROVIDER = "openai";
    env.OPENAI_API_KEY = "mock-key";
    const remote = await check(suggest(admin));
    assert.equal(remote.suggestion.source, "openai");
    assert.equal(remote.suggestion.body, "Suggested reply only");
    assert.deepEqual(JSON.parse(sentContext), {
      subject: input.subject, description: input.description, replies: [
        { sender: "customer", body: "Please help" },
        { sender: "staff", body: "Checking" },
      ],
    });
  } finally {
    globalThis.fetch = originalFetch;
    Object.assign(env, previous);
  }
  const staffHistory = await check(request(admin, messages));
  assert.equal(staffHistory.messages[0].authorId, bob.id);
  assert.equal(staffHistory.messages[0].kind, "note");
  assert.equal(staffHistory.pagination.total, 3);
  const first = await check(portal(sam, messages + "?limit=1"));
  assert.equal(first.pagination.total, 2);
  assert.equal(first.messages[0].body, "Checking");
  assert.equal(first.messages[0].authorId, undefined);
  assert.equal((await check(portal(sam, messages + "?limit=1&page=2"))).messages[0].id, reply.message.id);
  const endpoint = new URL(base).origin;
  function client(user: typeof owner, audience: string, tenant = org.id) {
    const socket = io(endpoint, {
      auth: { token: user.token, ticketId: ticket.id, organizationId: tenant, audience },
      transports: ["websocket"], reconnection: false, forceNew: true, autoConnect: false,
    });
    t.after(() => { socket.disconnect(); });
    return socket;
  }
  function waitFor(socket: Socket, event: string) {
    return new Promise<[{ id: string; body: string; authorId?: string }]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for " + event)), 15000);
      socket.once(event, value => {
        clearTimeout(timer);
        resolve([value]);
      });
    });
  }
  async function connect(socket: Socket, allowed = true) {
    const ready = waitFor(socket, allowed ? "connect" : "connect_error");
    socket.connect();
    await ready;
    assert.equal(socket.connected, allowed);
    return socket;
  }
  await connect(client(pat, "customer"), false);
  await connect(client(sam, "staff"), false);
  await connect(client(owner, "staff", other.id), false);
  await connect(client({ ...sam, token: "invalid" }, "customer"), false);
  const customer = await connect(client(sam, "customer"));
  const staff = await connect(client(owner, "staff"));
  const agent = await connect(client(bob, "staff"));
  const received: string[] = [];
  customer.on("ticket:message", message => received.push(message.body));
  const send = (socket: Socket, kind: string, input: unknown) =>
    socket.timeout(10000).emitWithAck("ticket:" + kind, input);
  const incoming = (socket: Socket) => waitFor(socket, "ticket:message");
  assert.equal((await send(customer, "note", body)).code, "FORBIDDEN");
  assert.equal((await send(agent, "reply", body)).code, "FORBIDDEN");
  assert.equal((await send(customer, "reply", { ...body, sender: "staff" })).code, "INVALID_MESSAGE");
  const agentReply = incoming(agent);
  const echo = incoming(customer);
  const customerReply = incoming(staff);
  const sent = await send(customer, "reply", { body: "Follow up" });
  assert.equal(sent.ok, true);
  assert.equal((await customerReply)[0].id, sent.message.id);
  assert.equal((await echo)[0].id, sent.message.id);
  assert.equal((await agentReply)[0].id, sent.message.id);
  const privateNote = incoming(agent);
  assert.equal((await send(staff, "note", { body: "Staff only" })).ok, true);
  assert.equal((await privateNote)[0].body, "Staff only");
  const disconnected = waitFor(agent, "disconnect");
  await OrganizationMembership.deleteOne({ organizationId: org._id, userId: bob.id });
  const publicReply = incoming(customer);
  const saved = await check(request(owner, messages, { body: "Done" }, org.id, "POST"), 201);
  const [live] = await publicReply;
  assert.equal(live.id, saved.message.id);
  assert.equal(live.authorId, undefined);
  assert.deepEqual(received, ["Follow up", "Done"]);
  await disconnected;
  assert.equal((await check(portal(sam, messages))).pagination.total, 4);
  const revoked = waitFor(staffBell, "disconnect");
  const resolved = waitFor(customerBell, "ticket:changed");
  await check(request(owner, path, { status: "resolved" }));
  await revoked;
  assert.deepEqual(await resolved, [{ ticketId: ticket.id }]);
  // Creation and status are visible. Assignment, priority and notes stay staff-only.
  assert.deepEqual(customerChanges, [{ ticketId: ticket.id }, { ticketId: ticket.id }]);
  assert.deepEqual(unexpected, []);
  await check(request(owner, path, { status: "closed" }));
  await check(suggest(owner), 409);
  assert.equal((await send(customer, "reply", body)).code, "TICKET_CLOSED");
  await check(portal(sam, messages, body), 409);
  await check(request(owner, path + "/notes", body, org.id, "POST"), 409);
  await check(portal(sam, messages));
  const customerInbox = await check(inbox(sam, "customer"));
  assert.equal(customerInbox.unreadCount, 4);
  assert.deepEqual(customerInbox.notifications.map((n: { kind: string }) => n.kind), ["status", "status", "reply", "reply"]);
  assert.equal(customerInbox.notifications[0].status, "closed");
  assert.equal((await check(inbox(pat, "customer", "/unread-count"))).unreadCount, 0);
  assert.equal((await check(inbox(alice, "staff", "/unread-count"))).unreadCount, 7);
  await check(inbox(bob, "staff"), 404);
  const reconnected = bell(sam, "customer");
  const initial = update(reconnected);
  reconnected.connect();
  assert.equal((await initial).unreadCount, 4);
  const cleared = update(reconnected);
  assert.equal((await check(inbox(sam, "customer", "/read-all"))).modifiedCount, 4);
  assert.deepEqual(await cleared, { action: "read-all", unreadCount: 0 });
  assert.equal((await check(inbox(sam, "customer", "/unread-count"))).unreadCount, 0);
  await Organization.updateOne({ _id: org._id }, { archivedAt: new Date() });
  await check(suggest(owner), 409);
  await check(portal(sam, messages), 404);
});
