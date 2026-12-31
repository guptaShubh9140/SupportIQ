import { initializeWorkflows, WorkflowRun } from "../src/models/workflow.model.js";
import { initializeNotificationModel, Notification } from "../src/models/notification.model.js";
import { scanFollowUps } from "../src/workflow-worker.js";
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

test("workflow routing, tenant permissions, revision checks and follow-up delivery", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  await initializeTicketModel();
  await initializeWorkflows();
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
  for (const user of [alice, admin]) {
    await OrganizationMembership.create({ organizationId: org._id, userId: user.id, email: user.email,
      role: user === admin ? "admin" : "agent", status: "active", invitedBy: owner.id });
  }
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/organizations/`;


  const request = async (path: string, code: number, user: typeof owner | null = owner, body?: object, method = body ? "POST" : "GET") => {
    const response = await fetch(path, {
      method,
      headers: { ...(user && { authorization: "Bearer " + user.token }), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, code, JSON.stringify(json));
    return json.data;
  };
  const portal = base.replace("/api/", "/api/customer/") + org.id + "/tickets";
  const path = base + org.id + "/workflows";
  const staff = base + org.id + "/tickets";
  const rule = { name: "Route invoices", trigger: "created", order: 1, enabled: true,
    keywords: ["INVOICE", "payment"], sentiment: null, category: null, priority: null,
    assignTo: alice.id, setPriority: "urgent", followUpMinutes: 5 };
  await request(path, 401, null);
  await request(path, 403, alice, rule);
  await request(path + "/history", 403, alice);
  await request(path, 404, bob);
  await request(path, 400, owner, { ...rule, assignTo: bob.id });
  await request(path, 400, owner, { ...rule, assignTo: null, followUpMinutes: null, setPriority: null });
  await request(path, 400, owner, { ...rule, followUpMinutes: 0 });
  await request(path, 400, owner, { ...rule, organizationId: other.id });
  const saved = await request(path, 201, admin, rule);
  await request(path, 409, owner, rule);
  await request(path, 201, owner, { ...rule, order: 2, name: "Later match", setPriority: "low", assignTo: owner.id });
  assert.equal((await request(base + other.id + "/workflows", 200)).rules.length, 0);
  await request(base + other.id + "/workflows/" + saved.id, 409, owner, { rule: { ...rule, assignTo: owner.id }, revision: 1 }, "PUT");

  const input = { subject: "Find invoice", description: "Where is the receipt?" };
  const created = (await request(portal, 201, bob, input)).ticket;
  assert.equal(created.assigneeId, undefined);
  const one = (await request(staff + "/" + created.id, 200)).ticket;
  assert.equal(one.assigneeId, alice.id);
  assert.equal(one.priority, "urgent");
  assert.equal(one.sla.priority, "urgent");
  const history = async () => (await request(path + "/history", 200)).runs;
  assert.equal((await history()).length, 1);
  assert.equal((await history())[0].state, "scheduled");
  await scanFollowUps();
  assert.equal(await Notification.countDocuments({ kind: "follow_up" }), 0);
  const future = new Date(Date.now() + 360000);
  await Promise.all([scanFollowUps(future), scanFollowUps(future)]);
  assert.equal(await Notification.countDocuments({ kind: "follow_up", recipientId: alice.id }), 1);
  assert.equal((await history())[0].state, "delivered");
  // Simulate a restart after persisting the bell notification but before recording delivery.
  await WorkflowRun.updateOne({ ticketId: created.id }, { state: "scheduled", availableAt: new Date() });
  await scanFollowUps(future);
  assert.equal(await Notification.countDocuments({ kind: "follow_up" }), 1);

  const manual = (await request(staff, 201, owner, { ...input, assigneeId: admin.id, requesterEmail: bob.email, priority: "low" })).ticket;
  assert.equal(manual.assigneeId, admin.id);
  assert.equal(manual.priority, "low");
  await request(path, 201, owner, { ...rule, order: 3, trigger: "reopened", keywords: [], setPriority: "medium", followUpMinutes: null });
  await request(staff + "/" + manual.id, 200, owner, { status: "resolved" }, "PATCH");
  await request(staff + "/" + manual.id, 200, owner, { status: "open" }, "PATCH");
  assert.equal((await history())[0].trigger, "reopened");
  await scanFollowUps(future);
  assert.equal((await WorkflowRun.findOne({ ticketId: manual.id, trigger: "created" }))?.state, "cancelled");
  const next = (await request(portal, 201, bob, { ...input, subject: "Other question" })).ticket;
  await request(path, 201, owner, { ...rule, trigger: "customer_reply", order: 4, keywords: ["urgent!"], followUpMinutes: null });
  await request(portal + "/" + next.id + "/messages", 201, bob, { body: "Urgent! Please check." });
  assert.equal((await Ticket.findById(next.id))?.assigneeId?.toString(), alice.id);
  assert.equal((await history())[0].trigger, "customer_reply");
  await request(portal, 201, bob, input);
  const edit = path + "/" + saved.id;
  const result = await request(edit, 200, admin, { revision: 1, rule: { ...rule, enabled: false } }, "PUT");
  assert.equal(result.revision, 2);
  await request(edit, 409, owner, { revision: 1, rule }, "PUT");
  await scanFollowUps(future);
  assert.equal((await history())[0].state, "cancelled");
  assert.equal((await request(base + other.id + "/workflows/history", 200)).runs.length, 0);
  await request(edit, 200, owner, { revision: 2 }, "DELETE");
  assert.equal((await request(path, 200)).rules.length, 3);
  await Organization.updateOne({ _id: org._id }, { archivedAt: new Date() });
  await request(path, 409);
});
