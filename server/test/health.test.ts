import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { env } from "../src/config/env.js";
import { app } from "../src/app.js";

test("GET /api/health returns the service status and applies middleware", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    await server[Symbol.asyncDispose]();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/health`;
  const origin = env.CLIENT_ORIGIN;
  const response = await fetch(url, { headers: { origin } });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    success: true,
    message: "SupportIQ server is running",
  });
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.ok(response.headers.has("ratelimit"));

  const other = await fetch(url, { headers: { origin: "https://example.org" } });
  assert.equal(other.headers.has("access-control-allow-origin"), false);
  await other.body?.cancel();
});

test("database health returns 503 when disconnected", async (t) => {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const probe = await fetch(`http://127.0.0.1:${address.port}/readyz`);
  assert.equal(probe.status, 503);
  assert.equal(probe.headers.has("ratelimit"), false);
  assert.deepEqual(await probe.json(), { ready: false });
  const response = await fetch(`http://127.0.0.1:${address.port}/api/health/db`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    success: false,
    code: "DATABASE_UNAVAILABLE",
    message: "The database is temporarily unavailable.",
  });
});
