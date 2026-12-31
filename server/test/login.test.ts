import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";

test("login validates credentials before database access and throttles repeated attempts", async t => {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/auth/login`;
  const post = (body: unknown, origin?: string) => fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    body: JSON.stringify(body),
  });
  const blocked = await post({}, "https://untrusted.example.org");
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "UNTRUSTED_ORIGIN");
  for (let i = 0; i < 10; i++) {
    const invalid = await post({ email: "invalid", password: "" });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "VALIDATION_ERROR");
  }
  const limited = await post({});
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.has("retry-after"));
  assert.equal((await limited.json()).code, "RATE_LIMIT_EXCEEDED");
});
