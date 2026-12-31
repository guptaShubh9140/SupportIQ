import assert from "node:assert/strict";
import test from "node:test";
import { validate } from "../src/auth/validation.ts";
import { AuthError, login, logout, refresh } from "../src/auth/api.ts";

const values = {
  name: "Sam Test",
  email: "sam@example.com",
  password: "sample-password",
  confirm: "sample-password",
};

test("registration checks identity and matching passwords", () => {
  assert.deepEqual(validate(values, true), {});
  const errors = validate({ ...values, name: "A", email: "missing-domain@", confirm: "different" }, true);
  assert.deepEqual(Object.keys(errors).sort(), ["confirm", "email", "name"]);
});

test("password length counts Unicode code points and caps UTF-8 bytes", () => {
  const check = password => validate({ ...values, password, confirm: password }, true);
  const emoji = "\u{1F600}";
  assert.ok(check(emoji.repeat(11)).password);
  assert.deepEqual(check(emoji.repeat(12)), {});
  assert.deepEqual(check(emoji.repeat(18)), {});
  assert.ok(check(emoji.repeat(18) + "x").password);
});

test("login only requires email and password", () => {
  const input = { ...values, name: "", confirm: "", password: "short" };
  assert.deepEqual(validate(input, false), {});
  assert.ok(validate({ ...input, password: "" }, false).password);
});

test("an invalid login surfaces a user-facing message", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ success: false, code: "INVALID_CREDENTIALS" }, { status: 401 }));
  await assert.rejects(login({ email: values.email, password: values.password }), error =>
    error instanceof AuthError && error.message.includes("Incorrect email or password"));
});

test("a gateway HTML response never leaks a JSON parse error into the sign-in form", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response("<html>Gateway</html>", { status: 502 }));
  await assert.rejects(login(values), error => error instanceof AuthError && error.code === "SERVER_STARTING");
});

test("overlapping refreshes share one request and logout waits for rotation", async t => {
  const calls = [];
  const pending = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    assert.equal(options.method, "POST");
    assert.equal(options.credentials, "same-origin");
    if (url.endsWith("/refresh")) await pending.promise;
    return Response.json({ success: true, data: {} });
  });
  const requests = [refresh(), refresh(), logout()];
  await Promise.resolve();
  assert.deepEqual(calls, ["/api/auth/refresh"]);
  pending.resolve();
  await Promise.all(requests);
  assert.deepEqual(calls, ["/api/auth/refresh", "/api/auth/logout"]);
});
