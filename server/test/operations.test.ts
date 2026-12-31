import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { app } from "../src/app.js";
import { env, parseEnv } from "../src/config/env.js";
import { createReportCache } from "../src/services/report-cache.js";

test("request IDs, redacted logs, non-cacheable API responses and input handling", async t => {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port + "/api";
  const logs: string[] = [];
  const previous = env.HTTP_LOGS;
  env.HTTP_LOGS = true;
  t.after(() => { env.HTTP_LOGS = previous; });
  t.mock.method(console, "info", (msg: string) => logs.push(msg));
  const ok = await fetch(base + "/health?search=private-value", {
    headers: { "x-request-id": "private-value", authorization: "Bearer private-value", cookie: "abc=private-value" },
  });
  const id = ok.headers.get("x-request-id");
  assert.match(id!, /^[a-f0-9-]{36}$/);
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assert.equal(ok.headers.has("x-powered-by"), false);
  const error = await fetch(base + "/health?limit=1&limit=2");
  assert.equal(error.status, 400);
  assert.notEqual(error.headers.get("x-request-id"), id);
  assert.equal((await error.json()).code, "VALIDATION_ERROR");
  const invalid = await fetch(base + "/auth/register", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "private-value", other: { constructor: "invalid" } }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, "INVALID_INPUT");
  assert.equal((await fetch(base + "/auth/login", { method: "POST", body: "bogus" })).status, 415);
  assert.ok(logs.some(row => row.includes(id!)));
  assert.ok(!logs.join("").includes("private-value"));
});

test("OpenAPI contract exposes operations, access schemes and uploads only when enabled", async t => {
  const settings = parseEnv({ NODE_ENV: "production", JWT_ACCESS_SECRET: "ab".repeat(32), MONGODB_URI: "mongodb://localhost/db" });
  assert.equal(settings.API_DOCS, false);
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = "http://127.0.0.1:" + addr.port + "/api";
  const response = await fetch(base + "/openapi.json");
  assert.equal(response.status, 200);
  const spec = await response.json();
  assert.equal(spec.openapi, "3.1.0");
  const operations = new Set<string>();
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const op of Object.values(item as Record<string, any>)) {
      assert.ok(!operations.has(op.operationId), op.operationId);
      operations.add(op.operationId);
      assert.deepEqual(op.parameters.filter((p: any) => p.in === "path").map((p: any) => p.name),
        Array.from(path.matchAll(/\{(\w+)\}/g), m => m[1]));
      for (const security of op.security) for (const name of Object.keys(security)) {
        assert.ok(spec.components.securitySchemes[name]);
      }
    }
  }
  assert.ok(operations.size >= 65);
  assert.ok(spec.paths["/api/organizations/{organizationId}/tickets/{ticketId}/messages"].post.requestBody.content["multipart/form-data"]);
  assert.deepEqual(spec.paths["/api/admin/metrics"].get.security, [{ bearer: [] }]);
  assert.equal((await fetch(base + "/docs")).status, 200);
  assert.equal((await fetch(base + "/docs/explorer.js")).status, 200);
  assert.equal((await fetch(base + "/docs/explorer.css")).status, 200);
});

test("cache shares concurrent loads, respects workspace changes and fails open to MongoDB", async () => {
  let loads = 0, broken = false;
  const values = new Map<string, string>();
  const store = {
    status: "ready",
    get: async (key: string) => { if (broken) throw new Error("offline"); return values.get(key) ?? null; },
    set: async (key: string, value: string, mode: string, seconds: number) => {
      assert.equal(mode, "EX");
      assert.ok(seconds > 0 && seconds <= 60);
      values.set(key, value);
      return "OK";
    },
  };
  const cache = createReportCache(store as unknown as Parameters<typeof createReportCache>[0]);
  const read = (workspace: string, date = "today") =>
    cache.load(workspace, "overview:" + date, async () => ({ total: ++loads }));
  assert.deepEqual(await Promise.all([read("a"), read("a")]), [{ total: 1 }, { total: 1 }]);
  assert.deepEqual(await read("a"), { total: 1 });
  assert.deepEqual(await read("b"), { total: 2 });
  assert.deepEqual(await read("a", "yesterday"), { total: 3 });
  await cache.invalidate("a");
  assert.deepEqual(await read("a"), { total: 4 });
  assert.deepEqual(await read("b"), { total: 2 });
  broken = true;
  assert.deepEqual(await read("a"), { total: 5 });
  assert.equal(cache.metrics().failures, 1);
  store.status = "end";
  assert.deepEqual(await read("a"), { total: 6 });
  await assert.rejects(cache.load("a", "trends", async () => { throw Error("unavailable"); }));
  assert.equal(cache.metrics().inFlight, 0);
});
