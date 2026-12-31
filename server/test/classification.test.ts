import assert from "node:assert/strict";
import test from "node:test";
import { classifyTicket } from "../src/classification/classifier.js";

const examples = [
  ["Production outage", "Website down for all users. This is unacceptable.", "technical", "urgent", "negative"],
  ["Duplicate charge", "I am furious about being charged twice. Refund my card.", "billing", "high", "negative"],
  ["Password trouble", "Cannot log in after changing password", "account", "high", "neutral"],
  ["Dark mode", "Please add dark mode. Love this app!", "feature_request", "low", "positive"],
  ["Strange activity", "I think someone hacked my account", "security", "urgent", "neutral"],
  ["Question", "What are your hours?", "general", "low", "neutral"],
] as const;
for (const [subject, description, category, priority, sentiment] of examples) {
  test("classifies " + subject, () => {
    const result = classifyTicket({ subject, description });
    assert.deepEqual([result.category, result.suggestedPriority, result.sentiment], [category, priority, sentiment]);
  });
}
test("ambiguous and unfamiliar tickets are flagged for review", () => {
  const unknown = classifyTicket({ subject: "xyz", description: "???" });
  assert.equal(unknown.needsReview, true);
  assert.equal(unknown.category, "general");
  assert.equal(unknown.suggestedPriority, "medium");
  assert.equal(unknown.sentiment, "neutral");
  const unhappy = classifyTicket({ subject: "I am not happy", description: "..." });
  assert.equal(unhappy.sentiment, "negative");
  assert.equal(unhappy.category, "general");
  assert.equal(unhappy.suggestedPriority, "medium");
  assert.equal(unhappy.needsReview, true);
});
test("strong negative sentiment alone does not escalate a minor issue", () => {
  const prediction = classifyTicket({ subject: "Minor typo", description: "I am extremely angry about the minor typo on the settings page" });
  assert.equal(prediction.suggestedPriority, "low");
  assert.equal(prediction.sentiment, "negative");
});
