import assert from "node:assert/strict";
import test from "node:test";
import { applyUpdate, inboxApi } from "../src/dashboard/inbox.ts";

const rows = Array.from({ length: 8 }, (_, id) => ({ id: String(id), readAt: null }));
const inbox = { notifications: rows, unreadCount: 15 };

test("new events respect the eight-item window, deduplicate and trust the full server count", () => {
  const event = { action: "new", notification: { id: "next", readAt: null }, unreadCount: 17 };
  const next = applyUpdate(inbox, event);
  assert.equal(next.unreadCount, 17);
  assert.deepEqual(next.notifications, [event.notification, ...rows.slice(0, 7)]);
  assert.deepEqual(applyUpdate(next, event), next);
  assert.equal(inbox.notifications[0].id, "0");
});

test("read events from another tab keep order, including reads outside the visible page", () => {
  const event = { action: "read", notification: { id: "2", readAt: "2026-12-30" }, unreadCount: 14 };
  const next = applyUpdate(inbox, event);
  assert.deepEqual(next.notifications[2], event.notification);
  assert.deepEqual(next.notifications.map(n => n.id), rows.map(n => n.id));
  const outside = applyUpdate(next, { ...event, notification: { id: "older" }, unreadCount: 13 });
  assert.deepEqual(outside.notifications, next.notifications);
  assert.equal(outside.unreadCount, 13);
  assert.equal(applyUpdate(next, { action: "read-all", unreadCount: 0 }).unreadCount, 0);
  assert.equal(applyUpdate(next, { action: "sync", unreadCount: 21 }).unreadCount, 21);
});

test("replaying events over a slower snapshot keeps the latest read state and count", () => {
  const fresh = { id: "new", readAt: null };
  const events = [
    { action: "new", notification: fresh, unreadCount: 16 },
    { action: "read", notification: { ...fresh, readAt: "2026-12-30" }, unreadCount: 15 },
  ];
  for (const snapshot of [inbox, applyUpdate(inbox, events[0])]) {
    const merged = events.reduce(applyUpdate, snapshot);
    assert.equal(merged.notifications.length, 8);
    assert.equal(merged.notifications[0].readAt, "2026-12-30");
    assert.equal(merged.notifications[1].id, "0");
    assert.equal(merged.unreadCount, 15);
  }
});

test("inbox actions use the signed-in audience and workspace, with no client-supplied recipient", async () => {
  for (const audience of ["customer", "staff"]) {
    const calls = [];
    const api = inboxApi({ request: async (...params) => calls.push(params) }, "team", audience);
    await api.list();
    await api.read("notice");
    await api.read();
    const path = "/team/" + audience;
    assert.deepEqual(calls, [
      [path + "?limit=8", "GET", undefined, "notifications"],
      [path + "/notice/read", "PATCH", {}, "notifications"],
      [path + "/read-all", "PATCH", {}, "notifications"],
    ]);
  }
});

test("email settings are scoped to the signed-in inbox and use only the verification code and choice", async () => {
  for (const audience of ["customer", "staff"]) {
    const calls = [];
    const api = inboxApi({ request: async (...params) => calls.push(params) }, "org", audience);
    await api.emails();
    await api.requestCode();
    await api.setEmail(true, "123456");
    await api.setEmail(false);
    const path = "/org/" + audience + "/email";
    assert.deepEqual(calls, [
      [path, "GET", undefined, "notifications"],
      [path + "/code", "POST", {}, "notifications"],
      [path, "PATCH", { enabled: true, code: "123456" }, "notifications"],
      [path, "PATCH", { enabled: false }, "notifications"],
    ]);
  }
});
