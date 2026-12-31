import test from "node:test";
import assert from "node:assert/strict";
import { actions, changes, period, queryString, reference } from "../src/dashboard/data.ts";
import { permissions } from "../src/workspaces/model.ts";

const ticket = { id: "0123456789abcdef01234567", status: "open", priority: "medium", assigneeId: null };

test("agents can claim only active unassigned tickets", () => {
  assert.equal(permissions("agent").manageTickets, false);
  assert.equal(actions(ticket, false, "agent").claim, true);
  assert.equal(actions(ticket, false, "agent").status, false);
  for (const status of ["resolved", "closed"]) {
    assert.equal(actions({ ...ticket, status }, false, "agent").claim, false);
  }
  const assigned = { ...ticket, assigneeId: "agent" };
  assert.equal(actions(assigned, false, "agent").claim, false);
  assert.equal(actions(assigned, false, "agent").status, true);
  assert.equal(actions(assigned, false, "other").status, false);
  assert.equal(actions(assigned, false, "agent").edit, false);
});

test("resolve before closing and limit reopening closed tickets to managers", () => {
  for (const role of ["owner", "admin"]) {
    const manager = permissions(role).manageTickets;
    assert.equal(manager, true);
    assert.equal(actions(ticket, manager, "me").choices.includes("closed"), false);
    assert.equal(actions({ ...ticket, status: "resolved" }, manager, "me").choices.includes("closed"), true);
    const closed = { ...ticket, status: "closed" };
    assert.equal(actions(closed, manager, "me").reopen, true);
    assert.equal(actions(closed, manager, "me").edit, false);
    assert.equal(actions(closed, false, "me").reopen, false);
  }
});

test("ticket edits preserve auto priority and support explicit unassignment", () => {
  const assigned = { ...ticket, assigneeId: "agent" };
  assert.deepEqual(changes(assigned, { priority: "medium", status: "pending", assigneeId: undefined }), { status: "pending" });
  assert.deepEqual(changes(assigned, { assigneeId: null }), { assigneeId: null });
  assert.deepEqual(changes(assigned, { priority: "urgent" }), { priority: "urgent" });
});

test("query strings omit blank filters and preserve literal email, plus and ID searches", () => {
  const url = new URLSearchParams(queryString({ q: "  a+b@example.org ", page: 3, view: "mine", status: "", priority: undefined }));
  assert.deepEqual(Object.fromEntries(url), { q: "a+b@example.org", page: "3", view: "mine" });
  assert.equal(queryString({ q: reference(ticket.id) }), "?q=%23234567");
});

test("current and previous reporting periods are adjacent inclusive UTC ranges", () => {
  const now = Date.parse("2026-01-01T23:30:00Z");
  assert.deepEqual(period(7, 0, now), { from: "2025-12-26", to: "2026-01-01" });
  assert.deepEqual(period(7, 7, now), { from: "2025-12-19", to: "2025-12-25" });
});
