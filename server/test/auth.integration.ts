import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeUserModel, User } from "../src/models/user.model.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("registration creates safe accounts and prevents duplicate emails including concurrent requests", { timeout: 60000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/auth/register`;
  const password = "sample-password-123";
  const input = { name: "  Example User  ", email: " EXAMPLE@example.org ", password };
  const post = (body: unknown) => fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const response = await post(input);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("set-cookie"), null);
  const json = await response.json();
  assert.equal(json.success, true);
  assert.equal(json.data.user.name, "Example User");
  assert.equal(json.data.user.email, "example@example.org");
  assert.equal(json.data.user.platformRole, "user");
  assert.equal(json.data.user.isActive, true);
  assert.equal(json.data.user.emailVerifiedAt, null);
  assert.deepEqual(Object.keys(json.data.user).sort(), [
    "createdAt", "email", "emailVerifiedAt", "id", "isActive", "name", "platformRole",
  ]);
  assert.doesNotMatch(JSON.stringify(json), /password|token/i);

  const saved = await User.findById(json.data.user.id).select("+passwordHash").orFail();
  assert.ok(saved.passwordHash);
  assert.notEqual(saved.passwordHash, password);
  assert.equal(await saved.verifyPassword(password), true);

  const duplicate = await post({ ...input, email: "example@EXAMPLE.ORG" });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).code, "DUPLICATE_RESOURCE");

  const privileged = await post({ ...input, email: "admin@example.org", platformRole: "super_admin" });
  assert.equal(privileged.status, 400);
  await privileged.json();
  assert.equal(await User.exists({ email: "admin@example.org" }), null);

  const concurrent = await Promise.all([
    post({ ...input, email: "concurrent@example.org" }),
    post({ ...input, email: "CONCURRENT@example.org" }),
  ]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), [201, 409]);
  await Promise.all(concurrent.map(result => result.json()));
  assert.equal(await User.countDocuments({ email: "concurrent@example.org" }), 1);
  assert.equal(await User.countDocuments(), 2);
});
