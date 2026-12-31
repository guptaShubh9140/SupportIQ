import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

// This check only talks to a local server. Use --exercise with a disposable DB.
const port = Number(process.env.SMOKE_PORT ?? 8080);
assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
const origin = "http://localhost:" + port;
const get = (path, init = {}) => fetch("http://127.0.0.1:" + port + path, {
  redirect: "error", signal: AbortSignal.timeout(10000), ...init,
});
async function check(path, status = 200, init) {
  const res = await get(path, init);
  assert.equal(res.status, status, path + " returned HTTP " + res.status);
  return res;
}

assert.deepEqual(await (await check("/readyz")).json(), { ready: true });
assert.equal((await (await check("/api/health/db")).json()).data.database, "connected");
if (process.argv.includes("--private-docs")) {
  await check("/api/docs", 404);
  await check("/api/openapi.json", 404);
}
const page = await check("/");
assert.equal(page.headers.get("x-frame-options"), "SAMEORIGIN");
assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'self'/);
const chat = await check("/chat.html?workspace=000000000000000000000000");
assert.equal(chat.headers.has("x-frame-options"), false);
assert.match(chat.headers.get("content-security-policy"), /frame-ancestors https: http:/);
for (const html of [await page.text(), await chat.text()]) {
  assert.match(html, /<div id="root">/);
  const sources = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)];
  assert.ok(sources.some(([, src]) => src.endsWith(".js")));
  for (const [, src] of sources) {
    const res = await check(src);
    assert.match(res.headers.get("cache-control"), /immutable/);
    assert.ok((await res.arrayBuffer()).byteLength);
  }
}
const widget = await check("/supportiq-widget.js");
assert.equal(widget.headers.get("cross-origin-resource-policy"), "cross-origin");
assert.match(await widget.text(), /chat\.html/);
assert.match((await check("/mark.svg")).headers.get("content-type"), /svg/);
for (const path of ["/.env", "/server/.env", "/src/main.tsx", "/assets/missing.js", "/api/missing"]) {
  const error = await check(path, 404);
  assert.equal((await error.json()).code, "ROUTE_NOT_FOUND");
}
const handshake = "/socket.io/?EIO=4&transport=polling";
assert.match(await (await check(handshake, 200, { headers: { origin } })).text(), /^0\{"sid":/);
await check(handshake, 403, { headers: { origin: "https://other.example.org" } });
console.log("Readiness, frontend assets, chat embedding, API routing and Socket.IO passed.");

if (process.argv.includes("--exercise")) {
  const id = randomBytes(8).toString("hex");
  const user = { email: "test-" + id + "@example.org", password: randomBytes(20).toString("hex") };
  const post = (path, body, code = 200, headers = {}) => check("/api/" + path, code, {
    method: "POST", headers: { origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  await post("auth/register", { name: "CI Owner", ...user }, 201);
  const login = await post("auth/login", user);
  const session = login.headers.get("set-cookie");
  assert.ok(session?.includes("HttpOnly") && session.includes("Secure") && session.includes("SameSite=Lax"));
  const cookie = session.split(";")[0];
  await post("auth/refresh", {}, 403, { cookie, origin: "https://other.example.org" });
  const refresh = await post("auth/refresh", {}, 200, { cookie });
  const authorization = "Bearer " + (await refresh.json()).data.accessToken;
  const workspace = await post("organizations", { name: "CI Workspace", slug: "ci-" + id }, 201, { authorization });
  const org = (await workspace.json()).data.organization;
  const billing = await check("/api/organizations/" + org.id + "/billing", 200, { headers: { authorization } });
  assert.equal((await billing.json()).data.plan, "free");
  console.log("Registration, secure cookie, refresh, workspace and billing passed.");
}
