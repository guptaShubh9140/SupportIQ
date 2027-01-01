import assert from "node:assert/strict";
import test from "node:test";
import { validate } from "../src/auth/validation.ts";
import { AuthError, login, logout, refresh } from "../src/auth/api.ts";
import { appOrigin } from "../src/launch.ts";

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

test("a returning visitor waits out gateway errors before sending credentials once", async t => {
  globalThis.location = { origin: appOrigin };
  t.after(() => { delete globalThis.location; });
  const later = Date.now() + 20 * 60_000;
  t.mock.method(Date, "now", () => later);
  t.mock.method(globalThis, "setTimeout", callback => setImmediate(callback));
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options]);
    if (calls.length === 1) return new Response("Bad Gateway", { status: 502 });
    if (calls.length === 2) return Response.json({ ready: true });
    return Response.json({ success: true, data: { user: { name: "Sam" } } });
  });
  const result = await login(values);
  assert.equal(result.user.name, "Sam");
  assert.deepEqual(calls.map(([url]) => url), [appOrigin + "/readyz", appOrigin + "/readyz", "/api/auth/login"]);
  for (const [, options] of calls.slice(0, 2)) {
    assert.equal(options.credentials, "omit");
    assert.equal(options.body, undefined);
  }
  assert.equal(calls[2][1].method, "POST");
});
