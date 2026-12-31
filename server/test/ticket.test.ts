import assert from "node:assert/strict";
import test from "node:test";
import { newTicket, ticketPatch, ticketQuery } from "../src/validators/ticket.validator.js";

test("ticket validation rejects protected fields and malformed values", () => {
  const input = { subject: " Help ", description: " Test ", requesterEmail: "TEST@example.org" };
  assert.equal(newTicket.parse(input).subject, "Help");
  for (const fields of [{ createdBy: "me" }, { status: "closed" }, { subject: " " }, { requesterEmail: "bad" }]) {
    assert.equal(newTicket.safeParse({ ...input, ...fields }).success, false);
  }
  for (const patch of [{}, { organizationId: "other" }, { status: "done" }, { priority: "fast" }, { assigneeId: "wrong" }]) {
    assert.equal(ticketPatch.safeParse(patch).success, false);
  }
});

test("ticket queries have bounded pagination and search", () => {
  assert.deepEqual(ticketQuery.parse({}), { page: 1, limit: 20 });
  for (const query of [{ q: "x".repeat(101) }, { limit: "101" }, { page: "0" }, { status: ["open"] }, { organizationId: "other" }]) {
    assert.equal(ticketQuery.safeParse(query).success, false);
  }
});
