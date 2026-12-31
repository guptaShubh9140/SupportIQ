import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { app } from "../src/app.js";
import { registrationSchema } from "../src/validators/auth.validator.js";

const valid = { name: "Example User", email: "example@example.org", password: "example-password-123" };

test("registration schema normalizes identity but preserves password whitespace", () => {
  const password = " example-password ";
  assert.deepEqual(registrationSchema.parse({ name: " Example User ", email: " EXAMPLE@EXAMPLE.ORG ", password }), {
    name: "Example User", email: "example@example.org", password,
  });
});

test("registration validates requests, prevents privileged fields and applies throttling", async t => {
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/auth/register`;
  const post = (body: unknown) => fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  for (const body of [
    {},
    { ...valid, email: "invalid-email" },
    { ...valid, password: "short" },
    { ...valid, password: "🙂".repeat(19) },
    { ...valid, platformRole: "super_admin" },
    { ...valid, emailVerifiedAt: "2026-01-01" },
  ]) {
    const response = await post(body);
    assert.equal(response.status, 400);
    const json = await response.json();
    assert.equal(json.code, "VALIDATION_ERROR");
    assert.equal(json.success, false);
    assert.doesNotMatch(JSON.stringify(json), /example-password-123/);
  }
  const unsupported = await fetch(url, { method: "POST", body: new URLSearchParams(valid) });
  assert.equal(unsupported.status, 415);
  assert.equal((await unsupported.json()).code, "UNSUPPORTED_MEDIA_TYPE");

  for (let i = 0; i < 3; i++) {
    const response = await post(valid);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "DATABASE_UNAVAILABLE");
  }
  const limited = await post(valid);
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.has("retry-after"));
  assert.equal((await limited.json()).code, "RATE_LIMIT_EXCEEDED");
});
