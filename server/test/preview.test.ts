import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";

test("static pages can read only public readiness without credentials", async t => {
  process.env.CLIENT_ORIGIN = "https://supportiq-ixhp.onrender.com";
  const { app } = await import("../src/app.js");
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  for (const origin of ["https://supportiq-preview.onrender.com", "https://supportiq-live-desk.onrender.com"]) {
    const probe = await fetch(url + "/readyz", { headers: { origin } });
    assert.equal(probe.headers.get("access-control-allow-origin"), origin);
    assert.equal(probe.headers.has("access-control-allow-credentials"), false);
    assert.deepEqual(await probe.json(), { ready: false });
    const response = await fetch(url + "/api/health", { headers: { origin } });
    assert.equal(response.headers.has("access-control-allow-origin"), false);
    await response.body?.cancel();
  }
  const blocked = await fetch(url + "/readyz", { headers: { origin: "https://unrelated.example" } });
  assert.equal(blocked.headers.has("access-control-allow-origin"), false);
  await blocked.body?.cancel();
});
