import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeAdminLog } from "../src/models/admin-event.model.js";
import { initializeBilling, Subscription } from "../src/models/billing.model.js";
import { initializeMembershipModel } from "../src/models/organization-membership.model.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeSessionModel, Session } from "../src/models/session.model.js";
import { initializeTicketModel, Ticket } from "../src/models/ticket.model.js";
import { initializeUserModel, createUser } from "../src/models/user.model.js";
import { promoteExistingUser } from "../src/services/admin.service.js";
import { loginUser, refreshUser } from "../src/services/auth.service.js";
import { checkout } from "../src/services/billing.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("platform analytics, suspension, archive controls, billing isolation and audit", { timeout: 120000 }, async t => {
  await startTestMongo(t);
  await Promise.all([initializeUserModel(), initializeSessionModel(), initializeMembershipModel(), initializeOrganizationModel(),
    initializeBilling(), initializeAdminLog(), initializeTicketModel()]);
  const password = "temporary-test-password";
  const account = async (name: string) => {
    const user = await createUser({ name, password, email: name + "@example.org" });
    const session = await loginUser({ email: user.email, password });
    return { id: user.id, email: user.email, access: session.data.accessToken, refresh: session.refreshToken };
  };
  const operator = await account("Operator"), owner = await account("Owner"), other = await account("Other");
  await promoteExistingUser(operator.email);
  await promoteExistingUser(other.email);
  const org = await Organization.create({ name: "First", slug: "first", ownerId: owner.id });
  await Ticket.create({ organizationId: org._id, createdBy: owner.id, requesterEmail: owner.email, subject: "Confidential", description: "Customer details" });
  await checkout(org._id, "pro");
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api";
  async function api(path: string, status = 200, body?: object, token = operator.access) {
    const response = await fetch(base + path, {
      method: body ? "PATCH" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return json.data;
  }
  const accountPath = "/admin/users/" + owner.id + "/status";
  const workspacePath = "/admin/workspaces/" + org.id + "/status";
  const reason = "Test access review";
  const suspend = { active: false, reason };
  for (const endpoint of ["analytics", "audit", "subscriptions", "workspaces"]) {
    await api("/admin/" + endpoint, 403, undefined, owner.access);
  }
  await api(accountPath, 403, suspend, owner.access);
  await api(workspacePath, 403, { archived: true, reason }, owner.access);
  await api("/organizations/" + org.id + "/tickets", 404);
  await api("/admin/analytics?days=4", 400);
  const overview = await api("/admin/analytics?days=7");
  assert.equal(overview.totalUsers, 3);
  assert.equal(overview.daily.length, 7);
  assert.equal(overview.daily.at(-1).tickets, 1);
  assert.equal(overview.gross, 99900);
  assert.equal(overview.monthlyValue, 99900);
  assert.equal(overview.plans.pro, 1);
  assert.equal((await api("/admin/workspaces?q=First")).workspaces[0].plan, "pro");
  const history = await api("/admin/subscriptions");
  assert.equal(history.mode, "demo");
  assert.doesNotMatch(JSON.stringify(history), /paymentId|subscriptionId|receipts|Confidential/);
  await api(accountPath, 400, { active: false });
  await api(accountPath, 400, { ...suspend, platformRole: "super_admin" });
  for (const admin of [operator, other]) await api("/admin/users/" + admin.id + "/status", 403, suspend);
  await api(accountPath, 200, suspend);
  await api(accountPath, 409, suspend);
  assert.equal(await Session.countDocuments({ userId: owner.id }), 0);
  await api("/auth/me", 401, undefined, owner.access);
  await assert.rejects(loginUser({ email: owner.email, password }), { code: "INVALID_CREDENTIALS" });
  assert.equal((await api("/admin/users?status=suspended&q=owner")).pagination.total, 1);
  await api(accountPath, 200, { active: true, reason });
  await api("/auth/me", 401, undefined, owner.access);
  await assert.rejects(refreshUser(owner.refresh), { code: "INVALID_REFRESH_TOKEN" });
  const access = (await loginUser({ email: owner.email, password })).data.accessToken;
  const remote = await Subscription.create({ organizationId: org._id, plan: "enterprise", planId: "plan_other",
    mode: "test", status: "created", amount: 399900 });
  await api(workspacePath, 409, { archived: true, reason });
  assert.equal((await api("/admin/subscriptions")).pagination.total, 1);
  await Subscription.updateOne({ _id: remote._id }, { $set: { open: false } });
  await api(workspacePath, 200, { archived: true, reason });
  await api("/organizations/" + org.id + "/restore", 409, {}, access);
  await api("/organizations/" + org.id + "/tickets", 409, undefined, access);
  await api(workspacePath, 200, { archived: false, reason });
  await api("/organizations/" + org.id + "/tickets", 200, undefined, access);
  const audit = await api("/admin/audit");
  assert.equal(audit.events.filter((item: { outcome: string }) => item.outcome === "applied").length, 4);
  assert.equal(audit.events[0].actorId, operator.id);
  assert.equal(audit.events[0].reason, reason);
  assert.equal((await api("/admin/audit?target=workspace&limit=1")).pagination.total, 3);
  assert.ok((await api("/admin/metrics")).database);
});
