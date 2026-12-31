import assert from "node:assert/strict";
import test from "node:test";
import { parseEnv } from "../src/config/env.js";
import { cosine, indexArticle, lexicalScore, splitText, terms } from "../src/services/knowledge-index.js";

test("knowledge sharing requires a separate opt-in", () => {
  const base = { JWT_ACCESS_SECRET: "ab".repeat(32) };
  assert.equal(parseEnv({ ...base, REPLY_PROVIDER: "openai", OPENAI_API_KEY: "fake" }).KNOWLEDGE_PROVIDER, "local");
  assert.throws(() => parseEnv({ ...base, KNOWLEDGE_PROVIDER: "openai" }), /OPENAI_API_KEY/);
});

test("long documents split into bounded passages and drafts have no index", async () => {
  const text = ("Find a receipt in Billing. ".repeat(60) + "\n\n").repeat(8) + "Last instruction.";
  const parts = splitText(text);
  assert.ok(parts.length > 5 && parts.every(p => p.length <= 800 && p.trim()));
  assert.ok(parts.at(-1)?.endsWith("Last instruction."));
  assert.equal((await indexArticle("Guide", text, false)).passages.length, 0);
  const indexed = await indexArticle("Guide", text, true);
  assert.ok(indexed.passages.every(p => p.terms.includes("guide") && !p.vector));
});

test("sparse retrieval and cosine distinguish relevant from unrelated passages", () => {
  const query = terms("How do I download my invoices?");
  assert.ok(lexicalScore(query, terms("Download an invoice in Billing")) > .7);
  assert.equal(lexicalScore(query, terms("Change a password")), 0);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([2, 0], [4, 0]), 1);
  assert.equal(cosine([2], [0]), 0);
});
