import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { app } from "../src/app.js";
import { createUser, initializeUserModel } from "../src/models/user.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeTicketModel, Ticket } from "../src/models/ticket.model.js";
import { loginUser } from "../src/services/auth.service.js";
import { reportCache } from "../src/services/report-cache.js";
import { startTestMongo } from "./helpers/local-mongo.js";

// Fixed local workload. The target, database, credentials and request count cannot be supplied remotely.
test("priority queue query plan and bounded dashboard load", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await Promise.all([initializeTicketModel(), initializeUserModel(), initializeSessionModel(), initializeOrganizationModel()]);
  const credentials = { email: "benchmark@example.org", password: randomBytes(24).toString("hex") };
  const owner = await createUser({ name: "Local Benchmark", ...credentials });
  const token = (await loginUser(credentials)).data.accessToken;
  const org = await Organization.create({ ownerId: owner._id, name: "Local benchmark", slug: "benchmark" });
  const now = Date.now();
  const size = 2000;
  await Ticket.collection.insertMany(Array.from({ length: size }, (_, i) => ({
    createdBy: owner._id, organizationId: org._id, requesterEmail: "request@example.org",
    subject: "Request " + i, description: "Simulated ticket", status: "open" as const,
    priority: i % 20 === 0 ? "urgent" as const : "low" as const, prioritySource: "manual" as const,
    createdAt: new Date(now - i * 1000), updatedAt: new Date(now - i * 1000),
  })));
  const filter = { organizationId: org._id, priority: "urgent" };
  const sort = { updatedAt: -1, _id: -1 } as const;
  const explain = (hint: Record<string, number>) =>
    Ticket.find(filter).sort(sort).limit(20).hint(hint).explain("executionStats");
  const baseline = await explain({ organizationId: 1, ...sort });
  const improved = await explain({ organizationId: 1, priority: 1, ...sort });
  const before = baseline.executionStats, after = improved.executionStats;
  assert.equal(before.nReturned, 20);
  assert.equal(after.nReturned, before.nReturned);
  assert.ok(after.totalDocsExamined < before.totalDocsExamined);
  console.log("Priority queue", { size, rows: after.nReturned, previousDocuments: before.totalDocsExamined,
    indexedDocuments: after.totalDocsExamined, indexedKeys: after.totalKeysExamined });

  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api/organizations/" + org.id;
  async function request(i: number) {
    const report = i % 2 === 0;
    const url = base + (report ? "/analytics/overview" : "/tickets?priority=urgent&limit=20");
    const start = performance.now();
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(report ? data.total : data.tickets.length, report ? size : 20);
    return performance.now() - start;
  }
  await Promise.all([request(0), request(1)]);
  const timings: number[] = [];
  const started = performance.now();
  await Promise.all(Array.from({ length: 6 }, async (_, worker) => {
    for (let round = 0; round < 10; round++) timings.push(await request(worker + round));
  }));
  const elapsed = performance.now() - started;
  timings.sort((a, b) => a - b);
  assert.equal(timings.length, 60);
  console.log("HTTP sample", { requests: timings.length, concurrency: 6, p50Ms: Math.round(timings[29]!),
    p95Ms: Math.round(timings[56]!), requestsPerSecond: Math.round(60000 / elapsed),
    sharedReportLoads: reportCache.metrics().shared });
});
