import { Usage } from "../src/models/billing.model.js";
import { period, plans } from "../src/services/entitlements.js";
import { randomUUID } from "node:crypto";
import { SupportChat, initializeChatModel } from "../src/models/chat.model.js";
import { Ticket } from "../src/models/ticket.model.js";
import { Notification } from "../src/models/notification.model.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { env } from "../src/config/env.js";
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

test("support widget isolation, grounded answers, guest and linked handoffs", { timeout: 150000 }, async t => {
  await startTestMongo(t);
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

  const portal = (user: typeof owner, path = "", body?: unknown, tenant = org.id) =>
    fetch(base.replace("/api/", "/api/customer/") + tenant + "/tickets" + path, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const config = (user: typeof owner, enabled?: boolean, tenant = org.id) =>
    fetch(base + tenant + "/chat", { method: enabled === undefined ? "GET" : "PUT",
      headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: enabled === undefined ? undefined : JSON.stringify({ enabled, greeting: "How can we help?" }) });
  const chat = (path = "", token = "", body?: object, user?: typeof owner, tenant = org.id) =>
    fetch(base.replace("/organizations/", "/chat/") + tenant + path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...(token && { "x-chat-token": token }),
        ...(user && { authorization: "Bearer " + user.token }) },
      body: JSON.stringify(body),
    });
  const start = async (user?: typeof owner) => (await check(chat("/sessions", "", {}, user), 201)).token;
  const input = (question: string, human = false) => ({ requestId: randomUUID(), question, human });
  const ask = (key: string, question: string, human = false, user?: typeof owner) =>
    check(chat("/messages", key, input(question, human), user));
  const publish = (title: string, body: string, chatEnabled: boolean, tenant = org.id) =>
    check(fetch(base + tenant + "/knowledge", { method: "POST",
      headers: { authorization: "Bearer " + owner.token, "content-type": "application/json" },
      body: JSON.stringify({ title, body, status: "published", chatEnabled }) }), 201);

  await check(chat(), 404);
  assert.equal((await config(alice, true)).status, 403);
  assert.equal((await check(config(owner))).enabled, false);
  await check(config(admin, true));
  await check(config(owner, true, other.id));
  assert.equal((await check(chat())).greeting, "How can we help?");
  await publish("Invoice download", "Open Billing to download an invoice.", true);
  await publish("Discount procedure", "Staff-only discount information", false);
  await publish("Discount", "Outside workspace", true, other.id);
  await check(chat("/sessions", "", { requesterId: sam.id }), 400);

  const guest = await start();
  assert.equal(guest.length, 64);
  const otherGuest = await start();
  await check(chat("/messages", "wrong"), 401);
  await check(chat("/messages", guest, undefined, undefined, other.id), 401);
  await check(chat("/messages", guest, undefined, sam), 401);
  await check(chat("/messages", guest, { ...input("hello"), ticketId: other.id }), 400);
  const answer = await ask(guest, "How do I download my invoice?");
  assert.equal(answer.turns[0].answer, "Open Billing to download an invoice.");
  assert.deepEqual(answer.turns[0].sources, ["Invoice download"]);
  assert.equal(await Ticket.countDocuments(), 0);
  const handoff = input("Discount procedure");
  const [a,b] = await Promise.all([check(chat("/messages", guest, handoff)), check(chat("/messages", guest, handoff))]);
  assert.equal(a.ticket.id, b.ticket.id);
  assert.equal(a.ticket.linked, false);
  assert.doesNotMatch(JSON.stringify(a), /Staff-only|Outside workspace|tokenHash|requesterId/);
  assert.equal(await Ticket.countDocuments(), 1);
  const id = a.ticket.id;
  const staff = (await check(request(owner, "/" + id))).ticket;
  assert.ok(staff.chatId && staff.sla && staff.classification);
  assert.match(staff.description, /Earlier chat/);
  assert.equal(staff.requesterEmail, "Website visitor");
  assert.equal(await Notification.countDocuments({ ticketId: id, recipientId: owner.id, kind: "created" }), 1);
  await check(portal(sam, "/" + id), 404);
  const reply = input("Any update?");
  await check(chat("/messages", guest, reply));
  await check(chat("/messages", guest, reply));
  const post = (target: string, body: string) => check(request(owner, "/" + id + target, { body }, org.id, "POST"), 201);
  await post("/notes", "Internal only");
  await post("/messages", "We will check");
  const messages = (await check(chat("/messages", guest))).messages;
  assert.deepEqual(messages.map((m: any) => m.body), ["Any update?", "We will check"]);
  assert.equal(messages[1].authorId, undefined);
  assert.deepEqual((await check(chat("/messages", otherGuest))).messages, []);
  const form = new FormData();
  form.append("attachments", new File(["text"], "help.txt", { type: "text/plain" }));
  const fileReply = await check(fetch(base + org.id + "/tickets/" + id + "/messages", {
    method: "POST", headers: { authorization: "Bearer " + owner.token }, body: form,
  }), 201);
  const file = fileReply.message;
  const path = "/messages/" + file.id + "/attachments/" + file.attachments[0].id;
  assert.equal(await (await chat(path, guest)).text(), "text");
  await check(chat(path, otherGuest), 404);
  const direct = await ask(otherGuest, "Talk to a person", true);
  assert.notEqual(direct.ticket.id, id);
  await check(chat(path, otherGuest), 404);
  await check(request(owner, "/" + id, { status: "resolved" }));
  await check(request(owner, "/" + id, { status: "closed" }));
  await check(chat("/messages", guest, input("reopen")), 409);

  const linked = await start(sam);
  await check(chat("/messages", linked), 401);
  await check(chat("/messages", linked, undefined, owner), 401);
  const result = await ask(linked, "agent", false, sam);
  assert.equal(result.ticket.linked, true);
  await check(portal(sam, "/" + result.ticket.id));
  // Exercise the generated-answer path without letting any requests leave the test process.
  const cloud = await start();
  await publish("Invoice download staff", "Confidential invoice download policy.", false);
  await SupportChat.updateOne({ handoff: false }, { $set: { turns: Array.from({ length: 20 }, () => ({
    requestId: randomUUID(), question: "Earlier question", answer: "Previous answer",
  })) } });
  const realFetch = globalThis.fetch;
  let providerInput = "";
  try {
    env.KNOWLEDGE_PROVIDER = "openai";
    env.OPENAI_API_KEY = "test-only";
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith("http://127.0.0.1:")) return realFetch(url, options);
      assert.equal(url, "https://api.openai.com/v1/responses");
      providerInput = JSON.parse(String(options?.body)).input;
      return Response.json({ status: "completed", output: [{ type: "message", role: "assistant", content: [
        { type: "output_text", text: JSON.stringify({ answer: "Use Billing to download your invoice.", citations: [1] }) },
      ] }] });
    };
    const generated = await ask(cloud, "Download invoice");
    assert.equal(generated.turns.length, 20);
    assert.equal(generated.turns.at(-1).answer, "Use Billing to download your invoice.");
    assert.equal(generated.ticket, undefined);
    assert.match(providerInput, /Open Billing/);
    assert.doesNotMatch(providerInput, /Confidential|Earlier question|Staff-only|Outside workspace/);
  } finally {
    globalThis.fetch = realFetch;
    env.KNOWLEDGE_PROVIDER = "local";
    env.OPENAI_API_KEY = "";
  }
  await check(config(owner, false));
  await check(chat("/messages", guest), 404);
  await check(config(owner, true));
  await SupportChat.updateMany({}, { $set: { expiresAt: new Date(0) } });
  await check(chat("/messages", guest), 401);
  assert.equal(await Ticket.countDocuments(), 3);
  const key = period(org._id, new Date()).key;
  await Usage.updateOne({ _id: key }, { $set: { chat: plans.free.chat } });
  const exhausted = await ask(await start(), "How do I download my invoice?");
  assert.ok(exhausted.ticket?.id);
  assert.equal(await Ticket.countDocuments(), 4);
  assert.equal((await Usage.findById(key))?.chat, plans.free.chat);
  await Organization.updateOne({ _id: org._id }, { $set: { archivedAt: new Date() } });
  await check(chat(), 404);
});
