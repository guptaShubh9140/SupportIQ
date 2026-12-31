import assert from "node:assert/strict";
import test from "node:test";
import { matches, ruleInput } from "../src/validators/workflow.validator.js";

test("routing combines filters with literal case-insensitive keyword alternatives", () => {
  const rule = ruleInput.parse({ name: "Billing risks", order: 1, enabled: true, trigger: "created",
    keywords: ["a+b", "refund"], priority: "high", category: "billing", sentiment: "negative",
    assignTo: null, setPriority: "urgent", followUpMinutes: null });
  const sample = { priority: "high", category: "billing", sentiment: "negative", text: "Please REFUND the order" };
  assert.ok(matches(rule, sample));
  assert.ok(matches(rule, { ...sample, text: "A+B" }));
  for (const field of ["priority", "category", "sentiment", "text"]) assert.ok(!matches(rule, { ...sample, [field]: "aab" }));
  assert.ok(matches({ ...rule, keywords: [] }, { ...sample, text: "" }));
});
