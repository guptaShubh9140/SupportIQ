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

test("CSAT submission, isolation, resolver attribution, dates and duplicate protection", { timeout: 150000 }, async t => {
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


  const request = async (path: string, code: number, user: typeof owner | null = owner, body?: object) => {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { ...(user && { authorization: "Bearer " + user.token }), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, code, JSON.stringify(json));
    return json.data;
  };
  const portal = base.replace("/api/", "/api/customer/");
  const url = (id: string, tenant = org.id) => portal + tenant + "/tickets/" + id;
  const report = base + org.id + "/analytics/feedback";
  const empty = await request(report, 200);
  assert.equal(empty.csat, null);
  assert.equal(empty.average, null);
  assert.equal(empty.daily.length, 30);
  await request(report, 403, alice);
  await request(report, 404, bob);
  await request(report + "?page=0", 400);
  const input = { organizationId: org._id, createdBy: bob.id, requesterId: bob.id, requesterEmail: bob.email,
    subject: "Invoice", description: "My invoice is missing", assigneeId: admin.id };
  const ticket = await Ticket.create(input);
  const post = url(ticket.id) + "/feedback";
  const good = { rating: 5, comment: "  Great support and quick response  " };
  await request(post, 401, null, good);
  await request(post, 409, bob, good);
  await Ticket.updateOne({ _id: ticket._id }, { status: "resolved", resolvedBy: alice.id, resolvedAt: new Date() });
  assert.equal((await request(url(ticket.id), 200, bob)).ticket.canRate, true);
  await request(post, 404, admin, good);
  await request(url(ticket.id, other.id) + "/feedback", 404, bob, good);
  for (const invalid of [{ rating: 0 }, { rating: 6 }, { rating: 3.5 }, { rating: "4" },
    { ...good, resolver: owner.id }, { rating: 2, comment: "x".repeat(1001) }]) await request(post, 400, bob, invalid);
  const race = await Promise.all([1, 2].map(() => fetch(post, { method: "POST", headers: {
    authorization: "Bearer " + bob.token, "content-type": "application/json" }, body: JSON.stringify(good) })));
  assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
  const receipt = (await request(url(ticket.id), 200, bob)).ticket.feedback;
  assert.deepEqual(Object.keys(receipt).sort(), ["comment", "rating", "submittedAt"]);
  assert.equal(receipt.comment, good.comment.trim());
  assert.equal((await request(base + org.id + "/tickets/" + ticket.id, 200, alice)).ticket.feedback, undefined);
  await Ticket.updateOne({ _id: ticket._id }, { status: "open", resolvedBy: null, resolvedAt: null });
  await request(post, 409, bob, good);
  const closed = { ...input, status: "closed" as const, resolvedBy: owner.id, resolvedAt: new Date() };
  const second = await Ticket.create(closed);
  await request(url(second.id) + "/feedback", 201, bob, { rating: 2, comment: "Terrible experience and horrible service" });
  const third = await Ticket.create(closed);
  await request(url(third.id) + "/feedback", 201, bob, { rating: 4 });
  const self = await Ticket.create({ ...closed, resolvedBy: bob.id });
  await request(url(self.id) + "/feedback", 409, bob, good);
  const data = await request(report, 200, admin);
  assert.equal(data.csat, 66.7);
  assert.equal(data.average, 3.67);
  assert.equal(data.satisfied, 2);
  assert.deepEqual(data.ratings.map((r: { count: number }) => r.count), [1, 1, 0, 1, 0]);
  assert.deepEqual(data.tones.map((r: { count: number }) => r.count), [1, 0, 1, 0]);
  assert.equal(data.agents.length, 2);
  assert.equal(data.agents[0].csat, 50);
  assert.equal(data.agents[1].userId, alice.id);
  assert.equal(data.agents[1].csat, 100);
  assert.equal(data.daily.at(-1).csat, 66.7);
  assert.equal(data.daily[0].csat, null);
  assert.equal((await request(report + "?from=2000-01-01&to=2000-01-01", 200)).count, 0);
  assert.equal((await request(base + other.id + "/analytics/feedback", 200)).count, 0);
  assert.equal((await request(report + "?page=2", 200)).responses.length, 0);
  await Organization.updateOne({ _id: org._id }, { archivedAt: new Date() });
  await request(report, 409);
  await request(post, 404, bob, good);
});
