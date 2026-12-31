import test from "node:test";
import assert from "node:assert/strict";
import { actionName, platformApi, money } from "../src/admin/api.ts";

test("platform directory separates search terms, pagination and filters", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    return Response.json({ success: true, data: {} });
  });
  const api = platformApi("test-token");
  await api.list("users", 2, " a+b@example.org ", "suspended");
  await api.list("subscriptions", 1, "", "pro");
  await api.list("audit", 1, "", "workspace");
  assert.equal(requests[0].url, "/api/admin/users?page=2&limit=10&q=a%2Bb%40example.org&status=suspended");
  assert.match(requests[1].url, /&plan=pro$/);
  assert.match(requests[2].url, /&target=workspace$/);
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-token");
  assert.equal(requests[0].options.cache, "no-store");
  assert.match(money(399900), /3,999/);
});

test("confirmed changes send only the selected status and reason", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    assert.equal(options.method, "PATCH");
    return Response.json({ success: true });
  });
  const api = platformApi("token");
  const target = { id: "123", name: "Demo", info: "sample", enable: false, kind: "users" };
  assert.equal(actionName(target), "Suspend");
  await api.update(target, "Review requested");
  const restore = { ...target, enable: true, kind: "workspaces" };
  assert.equal(actionName(restore), "Restore");
  await api.update(restore, "Review complete");
  assert.deepEqual(requests, [
    { url: "/api/admin/users/123/status", body: { active: false, reason: "Review requested" } },
    { url: "/api/admin/workspaces/123/status", body: { archived: false, reason: "Review complete" } },
  ]);
});

test("admin errors expose useful instructions without displaying raw server messages", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ code: "BILLING_OPEN", message: "internal" }, { status: 409 }));
  await assert.rejects(platformApi("token").metrics(), /owner must cancel/);
});
