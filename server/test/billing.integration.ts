import { env } from "../src/config/env.js";
import { initializeBilling, Usage } from "../src/models/billing.model.js";
import { consume, period } from "../src/services/entitlements.js";
import { createHmac } from "node:crypto";
import { initializeChatModel } from "../src/models/chat.model.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { initializeKnowledgeModel } from "../src/models/knowledge.model.js";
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

test("workspace billing, quota concurrency, checkout and signed webhook lifecycle", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeBilling();
  await initializeKnowledgeModel();
  await initializeChatModel();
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

  const org = await Organization.create({ ownerId: owner.id, name: "First", slug: "first" });
  const other = await Organization.create({ ownerId: owner.id, name: "Second", slug: "second" });
  for (const user of [alice, admin]) {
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

  const api = (path = "", body?: object, user = owner, tenant = org.id) =>
    fetch(base + tenant + "/billing" + path, {
      method: body ? "POST" : "GET", body: JSON.stringify(body),
      headers: { Authorization: "Bearer " + user.token, "Content-Type": "application/json" },
    });
  async function data(response: Promise<Response>, status = 200) {
    const res = await response;
    const json = await res.json();
    assert.equal(res.status, status, JSON.stringify(json));
    return json.data;
  }
  await data(api("", undefined, admin), 403);
  await data(api("/checkout", { plan: "pro" }, alice), 403);
  await data(api("/checkout", { plan: "pro", amount: 1 }), 400);
  assert.equal((await data(api())).plan, "free");
  await Usage.updateOne({ _id: period(org._id, new Date()).key }, { $set: { staff: 49, chat: 100 } }, { upsert: true });
  const ask = () => fetch(base + org.id + "/knowledge/ask", {
    method: "POST", body: JSON.stringify({ question: "How can I log in?" }),
    headers: { Authorization: "Bearer " + owner.token, "Content-Type": "application/json" },
  });
  assert.deepEqual((await Promise.all([ask(), ask()])).map(r => r.status).sort(), [200, 429]);
  assert.equal(await consume(org._id, "chat"), false);
  const start = () => api("/checkout", { plan: "pro" });
  assert.deepEqual((await Promise.all([start(), start()])).map(r => r.status).sort(), [200, 409]);
  const demo = await data(api());
  assert.equal(demo.plan, "pro");
  assert.equal(demo.usage.staff, 50);
  assert.equal(await consume(org._id, "chat"), true);
  assert.equal((await data(api("", undefined, owner, other.id))).plan, "free");
  await data(api("/cancel", { id: demo.subscription.id, status: "active" }));
  assert.equal((await data(api())).plan, "free");
  assert.equal((await data(api())).receipts.length, 1);

  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; env.BILLING_MODE = "demo"; });
  env.BILLING_MODE = "off";
  await data(start(), 409);
  env.BILLING_MODE = "test";
  const payment = { id: "pay_123", currency: "INR", amount: 99900, status: "captured", created_at: Math.floor(Date.now()/1000) };
  const remote = { id: "sub_abc", plan_id: "plan_pro", status: "created", paid_count: 0, quantity: 1, current_end: null as number | null };
  let price = 100, created = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1:")) return original(url, init);
    const body = JSON.parse(String(init?.body || "{}"));
    switch (String(url)) {
      case "https://api.razorpay.com/v1/plans/plan_pro":
        return Response.json({ id: remote.plan_id, interval: 1, period: "monthly", item: { currency: "INR", amount: price } });
      case "https://api.razorpay.com/v1/subscriptions":
        assert.equal(body.total_count, 12);
        created++;
        return Response.json(remote);
      case "https://api.razorpay.com/v1/subscriptions/sub_abc": return Response.json(remote);
      case "https://api.razorpay.com/v1/subscriptions/sub_abc/cancel":
        assert.equal(body.cancel_at_cycle_end, true);
        return Response.json(remote);
      case "https://api.razorpay.com/v1/payments/pay_123": return Response.json(payment);
      default: throw new Error("Unexpected provider request");
    }
  };
  await data(start(), 502);
  price = 99900;
  const result = await data(start());
  assert.equal(result.subscriptionId, remote.id);
  assert.deepEqual(await data(start()), result);
  assert.equal(created, 1);
  await data(fetch(base + org.id + "/archive", {
    method: "PATCH", headers: { Authorization: "Bearer " + owner.token },
  }), 409);
  assert.equal((await data(api())).plan, "free");
  const sign = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("hex");
  const callback = { razorpay_subscription_id: remote.id, razorpay_payment_id: payment.id,
    razorpay_signature: sign(env.RAZORPAY_KEY_SECRET!, payment.id + "|" + remote.id) };
  await data(api("/verify", { ...callback, razorpay_signature: "a".repeat(64) }), 400);
  await data(api("/verify", callback, owner, other.id), 409);
  Object.assign(remote, { status: "active", paid_count: 1, current_end: payment.created_at + 86400 });
  await data(api("/verify", callback));
  assert.equal((await data(api())).plan, "pro");
  remote.status = "pending";
  await data(api("/refresh", {}));
  assert.equal((await data(api())).plan, "free");
  remote.status = "active";
  const hook = async (eventId: string, tamper = false) => {
    const raw = JSON.stringify({ event: "subscription.charged", payload: {
      subscription: { entity: { id: remote.id, status: "active" } }, payment: { entity: payment },
    } }, null, 2);
    const res = await fetch(new URL("/api/billing/razorpay/webhook", base), {
      method: "POST", body: raw + (tamper ? " " : ""), headers: { "content-type": "application/json",
        "x-razorpay-signature": sign(env.RAZORPAY_WEBHOOK_SECRET!, raw), "x-razorpay-event-id": eventId },
    });
    assert.equal(res.status, tamper ? 400 : 200, await res.text());
  };
  await hook("first", true);
  await hook("first");
  assert.equal((await data(api())).plan, "pro");
  await hook("first");
  assert.equal((await data(api())).receipts.length, 1);
  payment.id = "pay_456";
  remote.paid_count++;
  await hook("renewal");
  assert.equal((await data(api())).receipts.length, 2);
  await data(api("/cancel", { id: remote.id, status: "created" }), 409);
  await data(api("/cancel", { id: remote.id, status: "active" }));
  assert.equal((await data(api())).subscription.cancelAtEnd, true);
  remote.status = "cancelled";
  await hook("delayed");
  assert.equal((await data(api())).plan, "free");
  remote.status = "active";
  await hook("late");
  assert.equal((await data(api())).subscription, null);
});
