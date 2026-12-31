import { initializeNotificationModel, Notification } from "../src/models/notification.model.js";
import { initializeTicketMessageModel } from "../src/models/ticket-message.model.js";
import { scanSla } from "../src/services/sla.service.js";
import { inboxEvents } from "../src/services/notification.service.js";
import { defaultPolicy } from "../src/config/sla.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeMembershipModel, OrganizationMembership } from "../src/models/organization-membership.model.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { initializeTicketModel, Ticket } from "../src/models/ticket.model.js";
import { initializeUserModel, createUser } from "../src/models/user.model.js";
import { loginUser } from "../src/services/auth.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("SLA policy, two independent clocks, escalation delivery and tenant isolation", { timeout: 90000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  await initializeTicketModel();
  await initializeTicketMessageModel();
  await initializeNotificationModel();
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
  t.after(async () => { await server[Symbol.asyncDispose](); });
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

  const policy = (who: typeof owner, input?: unknown, tenant = org.id) => fetch(base + tenant + "/sla", {
    method: input ? "PUT" : "GET", headers: { authorization: "Bearer " + who.token, "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  assert.deepEqual((await check(policy(alice))).policy, defaultPolicy);
  await check(policy(bob, defaultPolicy), 403);
  await check(policy(admin, defaultPolicy, other.id), 404);
  await check(policy(owner, { ...defaultPolicy, urgent: { reply: 2, resolution: 1 } }), 400);
  const custom = { ...defaultPolicy, urgent: { reply: 1, resolution: 2 } };
  await check(policy(admin, custom));
  const input = { subject: "Production outage", description: "Website down for all users. This is unacceptable." };
  const portal = (path: string, data?: object) => fetch(base.replace("/api/", "/api/customer/") + org.id + "/tickets" + path, {
    method: data ? "POST" : "GET", headers: { authorization: "Bearer " + bob.token, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
  const { ticket: publicTicket } = await check(portal("", input), 201);
  assert.equal(publicTicket.sla, undefined);
  const path = "/" + publicTicket.id;
  const current = async () => (await check(request(owner, path))).ticket;
  const { sla } = await current();
  assert.equal(sla.priority, "urgent");
  const start = Date.parse(sla.startedAt);
  assert.equal(Date.parse(sla.replyDueAt) - start, 60000);
  assert.equal(Date.parse(sla.resolutionDueAt) - start, 120000);
  await check(policy(owner, defaultPolicy));
  await check(request(owner, path, { assigneeId: alice.id, priority: "low" }));
  assert.deepEqual((await current()).sla, sla);
  const post = (kind: string) => request(alice, path + "/" + kind, { body: "Test" }, org.id, "POST");
  await check(post("notes"), 201);
  await check(portal(path + "/messages", { body: "Any update?" }), 201);
  assert.equal((await current()).sla.firstReplyAt, null);
  const events: string[] = [];
  const listen = ({ notification }: import("../src/services/notification.service.js").Change) => {
    if (notification?.kind.startsWith("sla_")) events.push(notification.kind);
  };
  inboxEvents.on("change", listen);
  t.after(() => { inboxEvents.off("change", listen); });
  const alerts = (kind: "sla_reply" | "sla_resolution") => Notification.find({ kind, ticketId: publicTicket.id });
  await scanSla(new Date(start + 59999));
  assert.equal((await alerts("sla_reply")).length, 0);
  const replyDeadline = new Date(start + 60000);
  await Promise.all([scanSla(replyDeadline), scanSla(replyDeadline)]);
  const first = await alerts("sla_reply");
  assert.equal(first.length, 3);
  assert.deepEqual(first.map(n => String(n.recipientId)).sort(), [owner.id, admin.id, alice.id].sort());
  assert.ok(first.every(n => n.audience === "staff" && String(n.organizationId) === org.id));
  assert.equal(events.length, 3);
  assert.equal((await current()).sla.replyEscalatedAt, replyDeadline.toISOString());
  assert.equal((await check(request(owner, "?sla=escalated&q=outage"))).pagination.total, 1);
  assert.equal((await check(request(owner, "?sla=escalated", undefined, other.id))).pagination.total, 0);

  // Simulate a crash after persisting notifications but before removing the pending marker.
  await Ticket.updateOne({ _id: publicTicket.id }, { $addToSet: { "sla.pending": "reply" } });
  await scanSla(replyDeadline);
  assert.equal((await alerts("sla_reply")).length, 3);
  assert.equal(events.length, 3);
  await scanSla(new Date(start + 120000));
  assert.equal((await alerts("sla_resolution")).length, 3);
  assert.equal(events.length, 6);
  assert.equal((await current()).priority, "low");
  await check(request(alice, path, { status: "resolved" }));
  assert.equal((await check(request(owner, "?sla=escalated"))).pagination.total, 0);
  await check(request(owner, path, { status: "closed" }));
  const { ticket: reopened } = await check(request(owner, path, { status: "open" }));
  assert.notEqual(reopened.sla.cycle, sla.cycle);
  assert.equal(reopened.sla.priority, "low");
  assert.equal(reopened.sla.replyEscalatedAt, null);
  await check(post("messages"), 201);
  const replied = await current();
  assert.ok(replied.sla.firstReplyAt);
  await check(post("messages"), 201);
  assert.equal((await current()).sla.firstReplyAt, replied.sla.firstReplyAt);
  await scanSla(new Date(reopened.sla.replyDueAt));
  assert.equal((await alerts("sla_reply")).length, 3);
  await check(request(owner, path, { status: "resolved" }));
  await scanSla(new Date(reopened.sla.resolutionDueAt));
  assert.equal((await alerts("sla_resolution")).length, 3);

  const { ticket: created } = await check(request(owner, "", { ...input, requesterEmail: "case@example.org", priority: "high" }, org.id, "POST"), 201);
  assert.equal(created.sla.priority, "high");
  await Organization.updateOne({ _id: org.id }, { archivedAt: new Date() });
  await check(policy(owner), 409);
  await scanSla(new Date(created.sla.resolutionDueAt));
  assert.equal((await Ticket.findById(created.id))?.sla?.resolutionEscalatedAt, null);
});
