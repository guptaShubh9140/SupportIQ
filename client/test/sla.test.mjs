import assert from "node:assert/strict";
import test from "node:test";
import { clockLabel, escalated } from "../src/dashboard/sla.ts";

test("SLA clocks show remaining time and distinguish timely and late completion", () => {
  const due = "2026-12-30T10:00:00Z";
  const t = Date.parse(due);
  assert.equal(clockLabel(due, null, false, t - 900000), "Due in 15m");
  assert.equal(clockLabel(due, null, false, t), "Overdue");
  assert.equal(clockLabel(due, due, true, t), "Met");
  assert.equal(clockLabel(due, "2026-12-30T10:00:01Z", true, t), "Late");
  assert.equal(clockLabel(due, null, true, t), "Stopped");
});

test("only active escalations show in the queue", () => {
  const sla = { replyEscalatedAt: "2026-12-30" };
  assert.equal(escalated({ status: "pending", sla }), true);
  assert.equal(escalated({ status: "open", sla: { resolutionEscalatedAt: "2026-12-30" } }), true);
  assert.equal(escalated({ status: "closed", sla }), false);
  assert.equal(escalated({ status: "resolved", sla }), false);
  assert.equal(escalated({ status: "open" }), false);
});
