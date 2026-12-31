import test from "node:test";
import assert from "node:assert/strict";
import { conversationApi } from "../src/dashboard/conversation.ts";
import { percent, responses } from "../src/dashboard/feedback.ts";

test("customer ratings are posted to the matching customer ticket", async () => {
  const api = conversationApi({ request: (...args) => args }, "workspace", "case", false);
  assert.deepEqual(await api.rate(4, "  Thanks!  "), [
    "/workspace/tickets/case/feedback", "POST", { rating: 4, comment: "Thanks!" }, "customer/organizations",
  ]);
});

test("empty days remain distinct from zero satisfaction", () => {
  assert.equal(percent(0), "0%");
  assert.equal(percent(null), "No ratings");
  assert.equal(percent(66.7), "66.7%");
  assert.equal(responses(1), "1 response");
  assert.equal(responses(0), "0 responses");
});
