import assert from "node:assert/strict";
import test from "node:test";
import { permissions, selectWorkspace, slugFor } from "../src/workspaces/model.ts";
import { workspaceApi } from "../src/workspaces/api.ts";

test("workspace IDs use normalized words within the server length limit", () => {
  assert.equal(slugFor("   Acme & Co.   Desk! "), "acme-co-desk");
  assert.equal(slugFor("hello" + "x".repeat(57) + " world"), "hello" + "x".repeat(57));
  assert.equal(slugFor("x".repeat(90)).length, 63);
});

test("selection falls back when a workspace is archived or no longer accessible", () => {
  const archived = { id: "1", archivedAt: "2026-01-01" };
  const a = { id: "2", archivedAt: null };
  const b = { id: "3", archivedAt: null };
  const items = [archived, a, b];
  assert.equal(selectWorkspace(items, "3"), b);
  assert.equal(selectWorkspace(items, "1"), a);
  assert.equal(selectWorkspace(items, "unknown"), a);
  assert.equal(selectWorkspace([archived], "1"), undefined);
  assert.equal(selectWorkspace([], "2"), undefined);
});

test("only owners can manage admins, change roles or edit workspaces", () => {
  for (const role of ["owner", "admin", "agent"]) {
    const p = permissions(role);
    assert.equal(p.manage("owner"), false);
    assert.equal(p.manage("admin"), role === "owner");
    assert.equal(p.changeRoles, role === "owner");
    assert.equal(p.manageWorkspace, role === "owner");
    assert.equal(p.viewTeam, role !== "agent");
    assert.equal(p.viewAnalytics, role !== "agent");
    assert.equal(p.manage("agent"), role !== "agent");
  }
});

test("workspace list includes later pages and authenticates every request", async t => {
  const api = workspaceApi("test-access", () => assert.fail("unexpected access change"));
  const pages = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    const url = new URL(path, "http://localhost");
    assert.equal(url.pathname, "/api/organizations");
    assert.equal(options.headers.Authorization, "Bearer test-access");
    const id = url.searchParams.get("page");
    pages.push(id);
    return Response.json({ success: true, data: { organizations: [{ id }], pagination: { totalPages: 2 } } });
  });
  assert.deepEqual(await api.list(), [{ id: "1" }, { id: "2" }]);
  assert.deepEqual(pages, ["1", "2"]);
});

test("invitation codes are sent in a POST body and kept out of the URL", async t => {
  const api = workspaceApi("test-access", () => {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/organizations/invitations/accept");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), { token: "test-code" });
    return Response.json({ success: true, data: { organization: { id: "abc" } } });
  });
  assert.equal((await api.join("test-code")).organization.id, "abc");
});

test("access denial requests a fresh list instead of trusting a cached role", async t => {
  let changed = false;
  const api = workspaceApi("test-access", () => { changed = true; });
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ success: false, code: "FORBIDDEN" }, { status: 403 }));
  await assert.rejects(api.remove("organization", "member"), /role/);
  assert.equal(changed, true);
});
