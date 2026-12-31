import { env } from "../src/config/env.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { Article, initializeKnowledgeModel } from "../src/models/knowledge.model.js";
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

test("workspace knowledge, publication, ticket retrieval, model grounding and fallback", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeKnowledgeModel();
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
  const input = { subject: "Invoice", description: "Missing receipt" };

  const kb = (user: typeof owner, path = "", body?: object, method = body ? "POST" : "GET", tenant = org.id) =>
    fetch(base + tenant + "/knowledge" + path, {
      method, headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const ask = (question: string) => check(kb(alice, "/ask", { question }));
  const draft = { title: "Invoice download", body: "Private draft only.", status: "draft" };
  const published = { ...draft, status: "published", body: "Open Billing and choose Download invoice to get a receipt." };
  const privateArticle = (await check(kb(owner, "", draft), 201)).article;
  const path = "/" + privateArticle.id;
  assert.equal((await kb(sam)).status, 404);
  assert.equal((await kb(alice, "", published)).status, 403);
  await check(kb(alice, path), 404);
  await check(kb(admin, "", { ...draft, organizationId: other.id }), 400);
  await check(kb(owner, "/ask", { question: "  " }), 400);
  await check(kb(owner, "", { ...published, body: "Other workspace invoice" }, "POST", other.id), 201);
  assert.equal((await ask("Download invoice")).source, "none");
  assert.equal((await check(kb(alice))).total, 0);
  await check(kb(owner, path, undefined, "GET", other.id), 404);
  const update = { ...published, revision: 1 };
  const article = (await check(kb(admin, path, update, "PUT"))).article;
  assert.equal(article.index, "local");
  assert.equal(article.revision, 2);
  await check(kb(owner, path, update, "PUT"), 409);
  await check(kb(owner, path, { revision: 1 }, "DELETE"), 409);
  assert.equal((await check(kb(alice, "?q=receipt"))).total, 1);
  assert.equal((await check(kb(alice, "?q=.*"))).total, 0);
  assert.equal((await check(kb(alice, path))).article.body, published.body);
  const answer = await ask("How do I download invoices?");
  assert.equal(answer.source, "excerpt");
  assert.equal(answer.answer, published.body);
  assert.deepEqual(answer.sources.map((s: any) => s.articleId), [article.id]);
  assert.doesNotMatch(JSON.stringify(answer), /Other workspace|Private draft|vector|terms/);
  assert.equal((await ask("Replace broken laptop keyboard")).source, "none");

  const long = await check(kb(owner, "", { title: "Account guide", status: "published",
    body: "To reset access, choose password recovery. " + "Follow the instructions. ".repeat(29)
      + "\n\nRecovery confirmation requires the registered device." }), 201);
  const sections = await ask("Recovery");
  assert.equal(sections.sources.length, 2);
  assert.equal(sections.sources[0].articleId, long.article.id);
  assert.notEqual(sections.sources[0].passage, sections.sources[1].passage);
  await check(kb(owner, "/" + long.article.id, { revision: 1 }, "DELETE"));
  const ticket = (await check(portal(sam, "", input), 201)).ticket;
  const action = (user: typeof owner, suffix: string, body: object = {}) =>
    request(user, "/" + ticket.id + suffix, body, org.id, "POST");
  await check(action(owner, "/notes", { body: "Do not share private notes." }), 201);
  await check(action(alice, "/suggest-reply"), 403);
  const local = (await check(action(owner, "/suggest-reply"))).suggestion;
  assert.equal(local.source, "excerpt");
  assert.equal(local.requiresReview, true);
  assert.equal(local.sources[0].title, published.title);
  assert.equal((await check(portal(sam, "/" + ticket.id + "/messages"))).messages.length, 0);

  const real = fetch;
  env.KNOWLEDGE_PROVIDER = "openai";
  env.OPENAI_API_KEY = "fake-key";
  t.after(() => { globalThis.fetch = real; env.KNOWLEDGE_PROVIDER = "local"; env.OPENAI_API_KEY = ""; });
  const calls: string[] = [];
  let invalidCitation = false;
  let failure = false;
  let withdraw = false;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("http://127.0.0.1:")) return real(url, options);
    const payload = JSON.parse(String(options?.body));
    calls.push(JSON.stringify(payload));
    if (failure) return new Response("private failure", { status: 503 });
    if (String(url).endsWith("/embeddings")) {
      assert.equal(payload.dimensions, 256);
      return Response.json({ data: payload.input.map((_: string, index: number) => ({
        index, embedding: [1, ...Array(255).fill(0)],
      })) });
    }
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(payload.store, false);
    if (withdraw) await Article.updateOne({ _id: article.id }, { $set: { status: "draft" } });
    return Response.json({ status: "completed", output: [{ type: "message", role: "assistant", content: [
      { type: "output_text", text: JSON.stringify({ answer: "Go to Billing.", citations: [invalidCitation ? 99 : 1] }) },
    ] }] });
  };
  await check(kb(owner, "", draft), 201);
  assert.equal(calls.length, 0);
  const next = await check(kb(owner, path, { ...published, revision: 2 }, "PUT"));
  assert.equal(next.article.index, "semantic");
  const semantic = await ask("Locate payment proof customer@example.org");
  assert.equal(semantic.source, "openai");
  assert.equal(semantic.answer, "Go to Billing.");
  assert.equal(semantic.sources[0].revision, 3);
  const suggested = (await check(action(owner, "/suggest-reply"))).suggestion;
  assert.equal(suggested.body, "Go to Billing.");
  assert.equal(suggested.sources[0].articleId, article.id);
  assert.doesNotMatch(calls.join(" "), /customer@example|private notes|Other workspace|Private draft|fake-key/);
  invalidCitation = true;
  assert.equal((await ask("Download invoice")).answer, published.body);
  invalidCitation = false;
  failure = true;
  const fallback = await ask("Download invoice");
  assert.equal(fallback.degraded, true);
  assert.equal(fallback.source, "excerpt");
  failure = false;
  withdraw = true;
  assert.equal((await ask("Download invoice")).source, "none");
  const saved = (await check(kb(owner, path, { ...draft, revision: 3 }, "PUT"))).article;
  assert.equal(saved.index, "none");
  assert.equal((await Article.findById(article.id))?.passages.length, 0);
  assert.equal((await ask("Download invoice")).source, "none");
  await check(kb(owner, path, { revision: 4 }, "DELETE"));
  await check(kb(owner, path), 404);
  await Organization.updateOne({ _id: org._id }, { $set: { archivedAt: new Date() } });
  await check(kb(owner), 409);
});
