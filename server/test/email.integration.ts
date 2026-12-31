import { env } from "../src/config/env.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { initializeEmailModels, EmailJob } from "../src/models/email.model.js";
import { processNextEmail } from "../src/email-worker.js";
import { Ticket } from "../src/models/ticket.model.js";
import { scanSla } from "../src/services/sla.service.js";
import { notifyEscalation } from "../src/services/notification.service.js";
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

test("email workflows, privacy, delivery leases, verification and retries", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeEmailModels();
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

  const realFetch = globalThis.fetch;
  const mail: { key: string; to: string[]; subject: string; text: string; html: string }[] = [];
  let responseStatus = 200;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return realFetch(url, options);
    assert.equal(url, "https://api.resend.com/emails");
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("Authorization"), "Bearer mock-resend-key");
    const data = JSON.parse(String(options?.body));
    assert.equal(data.from, "support@example.org");
    mail.push({ ...data, key: headers.get("Idempotency-Key")! });
    return Response.json({ id: "test-provider-id" }, { status: responseStatus });
  };
  t.after(() => { globalThis.fetch = realFetch; env.EMAIL_MODE = "preview"; });
  const settings = (user: typeof owner, audience: string, body?: object, code = false, tenant = org.id) =>
    fetch(new URL(base).origin + "/api/notifications/" + tenant + "/" + audience + "/email" + (code ? "/code" : ""), {
      method: code ? "POST" : body ? "PATCH" : "GET",
      headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  async function drain() {
    let count = 0;
    while (await processNextEmail()) assert.ok(++count < 100);
  }
  const { ticket } = await check(portal(sam, "", input), 201);
  const path = "/" + ticket.id;
  const post = (suffix: string) => request(owner, path + suffix, { body: "sensitive material" }, org.id, "POST");
  await drain();
  const customer = await check(settings(sam, "customer"));
  assert.equal(customer.mode, "preview");
  assert.equal(customer.recent.length, 1);
  assert.match(customer.recent[0].subject, /received/);
  assert.equal(customer.recent[0].state, "previewed");
  assert.equal((await check(settings(pat, "customer"))).recent.length, 0);
  assert.equal((await check(settings(sam, "customer", undefined, false, other.id))).recent.length, 0);
  await check(settings(sam, "staff"), 404);
  await check(settings(sam, "customer", { enabled: true, recipientId: pat.id }), 400);
  const before = await EmailJob.countDocuments();
  await check(post("/notes"), 201);
  assert.equal(await EmailJob.countDocuments(), before);
  await check(request(owner, path, { assigneeId: alice.id }));
  await check(portal(sam, path + "/messages", { body: "private words" }), 201);
  await check(post("/messages"), 201);
  await drain();
  const aliceInbox = await check(settings(alice, "staff"));
  assert.ok(aliceInbox.recent.some((row: any) => row.subject.includes("assigned")));
  assert.ok(aliceInbox.recent.some((row: any) => row.message.includes("customer added")));
  assert.doesNotMatch(JSON.stringify(aliceInbox), /private words|sensitive material|@example/);

  await check(settings(sam, "customer", { enabled: false }));
  await check(request(owner, path, { status: "pending" }));
  await drain();
  assert.equal(await EmailJob.countDocuments({ recipientId: sam.id, state: "skipped", kind: "status" }), 1);
  const due = new Date(Date.now() - 60000);
  await Ticket.updateOne({ _id: ticket.id }, { $set: { "sla.resolutionDueAt": due } });
  await scanSla();
  const updated = await Ticket.findById(ticket.id);
  assert.ok(updated);
  await notifyEscalation(updated, "resolution");
  await drain();
  assert.equal(await EmailJob.countDocuments({ kind: "sla_resolution", state: "previewed" }), 3);
  assert.equal(await EmailJob.countDocuments({ kind: "sla_resolution", recipientId: sam.id }), 0);
  assert.deepEqual(mail, []);
  const initial = await check(request(owner, "", { ...input, assigneeId: bob.id, requesterEmail: sam.email }, org.id, "POST"), 201);
  await OrganizationMembership.updateOne({ userId: bob.id }, { $set: { status: "removed" } });
  await drain();
  assert.equal(await EmailJob.countDocuments({ ticketId: initial.ticket.id, recipientId: bob.id, kind: "assigned", state: "skipped" }), 1);
  assert.equal(await EmailJob.countDocuments({ ticketId: initial.ticket.id, audience: "customer" }), 0);

  env.EMAIL_MODE = "resend";
  assert.equal((await check(settings(sam, "customer"))).enabled, false);
  await check(post("/messages"), 201);
  assert.deepEqual((await check(settings(sam, "customer"))).recent, []);
  await drain();
  assert.equal(mail.length, 0);
  await check(settings(sam, "customer", { enabled: true }), 400);
  await check(settings(sam, "customer", {}, true));
  await check(settings(sam, "customer", {}, true), 429);
  assert.deepEqual(mail[0]!.to, [sam.email]);
  const code = mail[0]!.text.match(/\d{6}/)![0];
  await check(settings(sam, "customer", { enabled: true, code: "000000" }), 400);
  assert.equal((await check(settings(sam, "customer", { enabled: true, code }))).verified, true);
  assert.equal((await check(settings(sam, "customer", undefined, false, other.id))).enabled, false);
  responseStatus = 429;
  await check(post("/messages"), 201);
  assert.equal(mail.length, 1);
  const worked = await Promise.all([processNextEmail(), processNextEmail()]);
  assert.equal(worked.filter(Boolean).length, 1);
  const retry = await EmailJob.findOne({ mode: "resend", state: "queued", attempts: 1 });
  assert.ok(retry);
  assert.ok(retry.availableAt.getTime() > Date.now());
  assert.equal(mail.length, 2);
  responseStatus = 200;
  await EmailJob.updateOne({ _id: retry._id }, { $set: { availableAt: due } });
  await drain();
  assert.equal(mail.length, 3);
  assert.equal(mail[1]!.key, mail[2]!.key);
  assert.deepEqual(mail[2]!.to, [sam.email]);
  assert.ok(mail[2]!.html.includes("/#/support/" + org.id + path));
  assert.doesNotMatch(JSON.stringify(mail[2]), /sensitive material|private words|mock-resend-key/);
  assert.equal((await EmailJob.findById(retry._id))?.state, "accepted");
  responseStatus = 422;
  await check(post("/messages"), 201);
  await drain();
  assert.equal(await EmailJob.countDocuments({ state: "failed", attempts: 1 }), 1);
  await check(post("/messages"), 201);
  await check(settings(sam, "customer", { enabled: false }));
  await drain();
  assert.equal(mail.length, 4);
  env.EMAIL_MODE = "off";
  const total = await EmailJob.countDocuments();
  await check(post("/messages"), 201);
  assert.equal(await EmailJob.countDocuments(), total);
});
