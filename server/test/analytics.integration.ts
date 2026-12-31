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

test("organization analytics, lifecycle metrics, daily activity and isolation", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  await initializeTicketModel();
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

  const dates = "?from=2026-04-01&to=2026-04-03";
  async function report(path: string, user: typeof owner | null = owner, code = 200, query = dates, tenant = org.id) {
    const response = await fetch(base + tenant + "/analytics/" + path + query, {
      headers: user ? { authorization: "Bearer " + user.token } : {},
    });
    const json = await response.json();
    assert.equal(response.status, code, JSON.stringify(json));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return json.data;
  }
  await report("overview", null, 401);
  await report("overview", bob, 404);
  await report("agents", alice, 403);
  await report("trends", admin, 404, dates, other.id);
  await report("overview", admin, 400, "?to=2026-04-01");
  await report("overview", owner, 400, "?organizationId=" + other.id);
  const empty = await report("overview", owner, 200, "");
  assert.deepEqual(empty.attention, { urgentUnassigned: 0, negativeActive: 0, review: 0 });
  assert.equal(empty.total, 0);
  assert.equal(empty.resolutionRatePercent, null);
  assert.equal(empty.averageResolutionMinutes, null);
  assert.equal(empty.byStatus.closed, 0);
  assert.deepEqual((await report("agents")).agents, []);

  const baseTicket = {
    organizationId: org._id, createdBy: owner.id, subject: "Private subject",
    requesterEmail: "private@example.org", description: "Private description",
  };
  const classification = {
    category: "billing", sentiment: "negative", suggestedPriority: "high",
    needsReview: false, classifiedAt: new Date(), model: "fixture",
  } as const;
  await Ticket.create([
    { ...baseTicket, createdAt: new Date("2026-04-01T00:00:00Z"), status: "closed", priority: "high",
      assigneeId: admin.id, resolvedBy: alice.id, resolvedAt: new Date("2026-04-01T00:30:00Z"),
      closedAt: new Date("2026-04-02T07:00:00Z"), classification },
    { ...baseTicket, createdAt: new Date("2026-04-01T08:00:00Z"), status: "resolved",
      resolvedAt: new Date("2026-04-01T09:30:00Z"), assigneeId: alice.id },
    { ...baseTicket, createdAt: new Date("2026-04-03T23:59:59.999Z"), status: "pending",
      assigneeId: alice.id, classification: { ...classification, sentiment: "positive" } },
    { ...baseTicket, createdAt: new Date("2026-04-03T11:00:00Z") },
    // Earlier work that was completed during the selected period.
    { ...baseTicket, createdAt: new Date("2026-03-31T23:00:00Z"), status: "resolved",
      resolvedBy: alice.id, resolvedAt: new Date("2026-04-01T00:00:00Z") },
    { ...baseTicket, createdAt: new Date("2026-04-04T00:00:00Z") },
    { ...baseTicket, organizationId: other._id, createdAt: new Date("2026-04-02T00:00:00Z"),
      status: "resolved", resolvedAt: new Date("2026-04-02T01:00:00Z"), resolvedBy: owner.id },
  ]);

  const overview = await report("overview", admin);
  assert.deepEqual(overview.period, { from: "2026-04-01", to: "2026-04-03", timezone: "UTC" });
  assert.equal(overview.total, 4);
  assert.equal(overview.resolved, 2);
  assert.equal(overview.resolutionRatePercent, 50);
  assert.equal(overview.unresolved, 2);
  assert.equal(overview.unassigned, 1);
  assert.equal(overview.averageResolutionMinutes, 60);
  assert.equal(overview.resolutionTimeSamples, 2);
  assert.deepEqual(overview.byStatus, { open: 1, in_progress: 0, pending: 1, resolved: 1, closed: 1 });
  assert.deepEqual(overview.byPriority, { low: 0, medium: 3, high: 1, urgent: 0 });
  assert.equal(overview.byCategory.billing, 2);
  assert.deepEqual(overview.bySentiment, { negative: 1, positive: 1, neutral: 0, unclassified: 2 });
  assert.deepEqual((await report("trends")).daily, [
    { date: "2026-04-01", created: 2, resolved: 3 },
    { date: "2026-04-02", created: 0, resolved: 0 },
    { date: "2026-04-03", created: 2, resolved: 0 },
  ]);
  const result = await report("agents", admin);
  assert.equal(result.unattributedResolutions, 1);
  assert.equal(result.agents.length, 2);
  assert.deepEqual(result.agents.find((a: {userId: string}) => a.userId === alice.id), {
    userId: alice.id, name: "alice", assigned: 2, unresolved: 1, resolved: 2, averageResolutionMinutes: 45,
  });
  assert.doesNotMatch(JSON.stringify([result, overview]), /example.org|Private subject|Private description/);
  const drill = (params: string) => report("tickets", admin, 200, dates + "&" + params);
  const review = dates + "&group=review";
  await report("tickets", alice, 403, review);
  await report("tickets", bob, 404, review);
  await report("tickets", admin, 404, review, other.id);
  for (const invalid of ["group=category", "group=priority&value=critical", "group=review&value=extra",
    "group=negativeActive&page=0", "group=urgentUnassigned&organizationId=" + other.id]) {
    await report("tickets", admin, 400, dates + "&" + invalid);
  }
  assert.equal((await drill("group=category&value=unclassified")).pagination.total, 2);
  assert.deepEqual(overview.attention, { urgentUnassigned: 0, negativeActive: 0, review: 0 });
  const flagged = { ...baseTicket, createdAt: new Date("2026-04-03T18:00:00Z"),
    classification: { ...classification, needsReview: true }, priority: "urgent" };
  await Ticket.create([
    ...Array.from({ length: 11 }, () => ({ ...flagged })),
    { ...flagged, status: "in_progress", assigneeId: alice.id },
    { ...flagged, status: "resolved" },
    { ...flagged, createdAt: new Date("2026-04-04T00:00:00Z") },
    { ...flagged, organizationId: other._id },
  ]);
  const updated = await report("overview");
  assert.deepEqual(updated.attention, { urgentUnassigned: 11, negativeActive: 12, review: 13 });
  for (const [group, count] of Object.entries(updated.attention)) {
    assert.equal((await drill("group=" + group)).pagination.total, count);
  }
  assert.equal((await drill("group=priority&value=urgent")).pagination.total, updated.byPriority.urgent);
  assert.equal((await drill("group=category&value=billing")).pagination.total, updated.byCategory.billing);
  assert.equal((await drill("group=sentiment&value=negative")).pagination.total, updated.bySentiment.negative);
  const first = await drill("group=review");
  const second = await drill("group=review&page=2");
  assert.equal(first.tickets.length, 10);
  assert.equal(second.tickets.length, 3);
  assert.equal(new Set([...first.tickets, ...second.tickets].map(row => row.id)).size, 13);
  assert.deepEqual(Object.keys(first.tickets[0]).sort(), ["createdAt", "id", "priority", "status", "subject"]);
  await Organization.updateOne({ _id: org._id }, { archivedAt: new Date() });
  await report("overview", owner, 409);
  await report("tickets", owner, 409, review);
});
