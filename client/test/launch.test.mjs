import assert from "node:assert/strict";
import test from "node:test";
import { appOrigin, waitForApp } from "../src/launch.ts";

test("launch waits for a ready database, even after a gateway error and an HTML startup page", async t => {
  const replies = [
    new Response(null, { status: 502 }), new Response("<html>Starting</html>"),
    Response.json({ ready: false }), Response.json({ ready: true }),
  ];
  const request = t.mock.method(globalThis, "fetch", async () => replies.shift());
  t.mock.method(globalThis, "setTimeout", callback => setImmediate(callback));
  assert.equal(await waitForApp(new AbortController().signal), true);
  assert.equal(request.mock.callCount(), 4);
  for (const { arguments: [url, init] } of request.mock.calls) {
    assert.equal(url, appOrigin + "/readyz");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
  }
});

test("cancel and deadline stop the launcher before another request", async t => {
  const deadline = new AbortController();
  const cancel = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  const request = t.mock.method(globalThis, "fetch", async () => {
    deadline.abort();
    throw new Error("offline");
  });
  assert.equal(await waitForApp(cancel.signal), false);
  cancel.abort();
  assert.equal(await waitForApp(cancel.signal), false);
  assert.equal(request.mock.callCount(), 1);
});
