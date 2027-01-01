import { once } from "node:events";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import test from "node:test";
import { starting } from "../src/starting.js";

test("startup keeps readiness false, holds off API writes and lets browsers retry", async t => {
  const server = createServer(starting).listen(0, "127.0.0.1");
  t.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const probe = await fetch(base + "/readyz");
  assert.equal(probe.status, 503);
  assert.equal(probe.headers.get("cache-control"), "no-store");
  assert.deepEqual(await probe.json(), { ready: false });
  const write = await fetch(base + "/api/auth/register", { method: "POST", body: "private" });
  assert.equal(write.status, 503);
  assert.deepEqual(await write.json(), { success: false, code: "SERVER_STARTING" });
  const page = await fetch(base, { headers: { accept: "text/html" } });
  assert.equal(page.headers.get("retry-after"), "3");
  assert.match(await page.text(), /http-equiv="refresh"/);
});
