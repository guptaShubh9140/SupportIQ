// Run through stdin inside the Compose app container, with /app/server as its working directory.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { reportCache, stopReportCache } from "./dist/services/report-cache.js";

try {
  for (let i = 0; i < 80 && !reportCache.metrics().ready; i++) await wait(250);
  assert.ok(reportCache.metrics().ready, "Report cache unavailable");
  const key = randomUUID();
  let queries = 0;
  const read = () => reportCache.load(key, "ci", async () => ({ total: ++queries }));
  assert.deepEqual(await read(), { total: 1 });
  assert.deepEqual(await read(), { total: 1 });
  await reportCache.invalidate(key);
  assert.deepEqual(await read(), { total: 2 });
  assert.equal(reportCache.metrics().hits, 1);
  assert.equal(reportCache.metrics().failures, 0);
  console.log("Redis cache hit and invalidation passed");
} finally {
  stopReportCache();
}
