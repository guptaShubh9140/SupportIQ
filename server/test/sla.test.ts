import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { defaultPolicy, policySchema, startSla } from "../src/config/sla.js";
import { env, parseEnv } from "../src/config/env.js";
import { startSlaWorker } from "../src/sla-worker.js";

test("SLA windows run continuously across UTC boundaries with a unique cycle per reopening", () => {
  const date = new Date("2026-12-31T23:55:00Z");
  const urgent = startSla(undefined, "urgent", date);
  assert.equal(urgent.replyDueAt.toISOString(), "2027-01-01T00:10:00.000Z");
  assert.equal(urgent.resolutionDueAt.toISOString(), "2027-01-01T03:55:00.000Z");
  assert.notEqual(startSla(undefined, "urgent", date).cycle.toString(), urgent.cycle.toString());
  assert.equal(startSla(defaultPolicy, "low", date).resolutionDueAt.getTime() - date.getTime(), 48 * 3600000);
});

test("reject invalid policies, queue identifiers and Redis URLs", () => {
  for (const [reply, resolution] of [[0, 1], [2, 1], [0.5, 1], [1, 43201]]) {
    assert.equal(policySchema.safeParse({ ...defaultPolicy, low: { reply, resolution } }).success, false);
  }
  const secret = { JWT_ACCESS_SECRET: "ab".repeat(32) };
  assert.throws(() => parseEnv({ ...secret, SLA_QUEUE: "group:queue" }), /SLA_QUEUE/);
  assert.throws(() => parseEnv({ ...secret, REDIS_URL: "https://example.org" }), /REDIS_URL/);
  assert.equal(parseEnv({ ...secret, REDIS_URL: "rediss://localhost:6380" }).SLA_SCAN_MS, 30000);
});

test("local worker catches up immediately, never overlaps scans and stops cleanly", async () => {
  let active = 0;
  let runs = 0;
  let peak = 0;
  const stop = startSlaWorker({ ...env, REDIS_URL: undefined, SLA_SCAN_MS: 10 }, async () => {
    runs++;
    active++;
    peak = Math.max(peak, active);
    await wait(30);
    active--;
  });
  assert.equal(runs, 1);
  await wait(140);
  await stop();
  const atStop = runs;
  await wait(40);
  assert.equal(peak, 1);
  assert.equal(active, 0);
  assert.equal(runs, atStop);
  assert.ok(runs >= 2);
});
