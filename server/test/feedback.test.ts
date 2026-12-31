import assert from "node:assert/strict";
import test from "node:test";
import { classifyFeedback } from "../src/classification/classifier.js";

test("feedback classifier distinguishes short praise and negation", () => {
  for (const word of ["good", "happy", "satisfied", "helpful"]) {
    assert.equal(classifyFeedback(word).sentiment, "positive", word);
    assert.equal(classifyFeedback("not " + word).sentiment, "negative", word);
  }
  assert.equal(classifyFeedback("I wasn't happy").sentiment, "negative");
  assert.equal(classifyFeedback("It was okay").sentiment, "neutral");
});

test("an absent comment is distinct from a comment the classifier cannot interpret", () => {
  assert.deepEqual(classifyFeedback("  "), { sentiment: null, needsReview: false });
  assert.deepEqual(classifyFeedback("xyz"), { sentiment: null, needsReview: true });
  assert.deepEqual(classifyFeedback("support"), { sentiment: null, needsReview: true });
});
