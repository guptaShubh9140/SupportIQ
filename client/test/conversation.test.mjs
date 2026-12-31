import test from "node:test";
import assert from "node:assert/strict";
import { conversationApi, conversationRights, mergeMessages, portalApi, refreshHistory } from "../src/dashboard/conversation.ts";

const ticket = { status: "open", assigneeId: "alice" };

test("only managers and assigned staff can reply or request suggestions, all active staff can leave notes", () => {
  const all = { reply: true, note: true, suggest: true };
  const notes = { reply: false, note: true, suggest: false };
  assert.deepEqual(conversationRights(ticket, "alice", false, true), all);
  assert.deepEqual(conversationRights(ticket, "bob", true, true), all);
  assert.deepEqual(conversationRights(ticket, "bob", false, true), notes);
  assert.deepEqual(conversationRights({ status: "open" }, "alice", false, true), notes);
  assert.deepEqual(conversationRights(ticket, "alice", true, false), { reply: true, note: false, suggest: false });
});

test("closed tickets are read-only for every audience", () => {
  for (const staff of [true, false]) {
    assert.deepEqual(conversationRights({ ...ticket, status: "closed" }, "alice", true, staff),
      { reply: false, note: false, suggest: false });
  }
});

test("history, live events and saved responses merge by ID, with private notes excluded from customer views", () => {
  const a = { id: "a", kind: "reply", createdAt: "2026-01-01" };
  const b = { ...a, id: "b", kind: "note" };
  const c = { ...a, id: "c", createdAt: "2026-01-02" };
  assert.deepEqual(mergeMessages([c, b], [b, a, c], true), [a, b, c]);
  assert.deepEqual(mergeMessages([b, c], [b, a], false), [a, c]);
});

test("refresh retains overlapping history, avoids duplicate pages and preserves concurrent posts", () => {
  const rows = Array.from({ length: 55 }, (_, i) => ({
    kind: "reply", id: String(i), createdAt: new Date(i * 1000).toISOString(),
  }));
  const page = rows.slice(30, 50).reverse();
  assert.deepEqual(refreshHistory(rows, page, 50, false), { messages: rows, next: undefined });
  assert.equal(refreshHistory(rows.slice(10), page, 50, false).next, 3);
  const gap = refreshHistory(rows.slice(0, 10), page, 50, false);
  assert.equal(gap.next, 2);
  assert.deepEqual(gap.messages, rows.slice(30, 50));
});

test("customer and staff operations use separate authenticated routes", async () => {
  const calls = [];
  const client = { request: async (...args) => calls.push(args) };
  const staff = conversationApi(client, "org", "case", true);
  const customer = conversationApi(client, "org", "case", false);
  await staff.send("note", "private");
  await staff.suggest("friendly");
  await customer.get();
  await customer.history(2);
  await customer.send("reply", "hello");
  await portalApi(client, "org").create("Invoice", "Resend");
  assert.deepEqual(calls, [
    ["/org/tickets/case/notes", "POST", { body: "private" }, "organizations"],
    ["/org/tickets/case/suggest-reply", "POST", { tone: "friendly" }, "organizations"],
    ["/org/tickets/case", "GET", undefined, "customer/organizations"],
    ["/org/tickets/case/messages?limit=20&page=2", "GET", undefined, "customer/organizations"],
    ["/org/tickets/case/messages", "POST", { body: "hello" }, "customer/organizations"],
    ["/org/tickets", "POST", { subject: "Invoice", description: "Resend" }, "customer/organizations"],
  ]);
});

test("multipart posts keep files with their audience and downloads use the authenticated message route", async () => {
  for (const staff of [true, false]) {
    const api = conversationApi({ request: (...args) => args }, "org", "ticket", staff);
    const file = new File(["log"], "report.txt", { type: "text/plain" });
    const [path, method, data, base] = api.send(staff ? "note" : "reply", "", [file]);
    assert.equal(path, "/org/tickets/ticket/" + (staff ? "notes" : "messages"));
    assert.equal(method, "POST");
    assert.equal(base, staff ? "organizations" : "customer/organizations");
    assert.equal(data.get("body"), "");
    assert.equal(await data.get("attachments").text(), "log");
    assert.deepEqual(api.download("msg", "file"), [
      "/org/tickets/ticket/messages/msg/attachments/file", "GET", undefined, base, true,
    ]);
  }
});

test("article management uses workspace-scoped URLs, escaped searches and revisions", async () => {
  const { knowledgeApi } = await import("../src/dashboard/knowledge.ts");
  const api = knowledgeApi({ request: (...args) => args }, "team");
  const root = "/team/knowledge";
  const input = { title: "Guide", body: "Open Billing.", status: "published" };
  const item = { id: "123", revision: 2, ...input };
  assert.deepEqual(api.list(" tips & help ", "published", 2), [root + "?q=tips+%26+help&page=2&status=published"]);
  assert.deepEqual(api.read(item.id), [root + "/123"]);
  assert.deepEqual(api.save(input), [root, "POST", input]);
  assert.deepEqual(api.save(input, item), [root + "/123", "PUT", { ...input, revision: 2 }]);
  assert.deepEqual(api.remove(item), [root + "/123", "DELETE", { revision: 2 }]);
  assert.deepEqual(api.ask(" Can I download an invoice? "), [root + "/ask", "POST", { question: "Can I download an invoice?" }]);
});

test("chat sessions keep the guest credential out of links and host snippets", async t => {
  const { chatApi, embedCode } = await import("../src/chat/api.ts");
  const org = "a".repeat(24);
  const origin = "https://desk.example.org";
  assert.equal(embedCode(origin, org), '<script async src="' + origin + '/supportiq-widget.js" data-workspace="' + org + '"></script>');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return Response.json({ success: true, data: {} });
  };
  const api = chatApi(org);
  await api.start();
  await api.read("guest-secret");
  await api.send("guest-secret", { question: "Hi", human: true, requestId: "client-request" });
  await chatApi(org, "auth-secret").read("linked-secret");
  for (const request of requests) {
    assert.equal(request.credentials, "omit");
    assert.doesNotMatch(request.url, /secret/);
    assert.equal(request.redirect, "error");
  }
  assert.equal(requests[1].headers.Authorization, undefined);
  assert.equal(requests[2].headers["X-Chat-Token"], "guest-secret");
  assert.equal(JSON.parse(requests[2].body).human, true);
  assert.equal(requests[3].headers.Authorization, "Bearer auth-secret");
  assert.equal(requests[3].headers["X-Chat-Token"], "linked-secret");
});
