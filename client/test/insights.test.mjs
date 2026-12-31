import test from "node:test";
import assert from "node:assert/strict";
import { insight, recommendation, reportCsv, sortAgents, topics, duration } from "../src/dashboard/insights.ts";

const stats = {
  period: { from: "2026-04-01", to: "2026-04-07" },
  total: 14, resolved: 0, unresolved: 14, resolutionRatePercent: 0,
  averageResolutionMinutes: null, resolutionTimeSamples: 0,
  byCategory: { technical: 6, general: 1, billing: 4, unclassified: 3 },
  bySentiment: { negative: 2 }, byPriority: { high: 3 }, byStatus: { open: 14 },
  attention: { urgentUnassigned: 1, negativeActive: 2, review: 3 },
};
const previous = { ...stats, byCategory: { technical: 8, billing: 1, unclassified: 5 } };

test("the summary uses the largest count increase and handles ties and missing baselines", () => {
  assert.equal(topics(stats, previous)[0].key, "technical");
  assert.match(insight(stats, previous), /Billing category rose from 1 to 4/);
  assert.match(insight(stats, { ...previous, total: 0 }), /Technical is the most common/);
  assert.match(insight({ ...stats, byCategory: { billing: 7, account: 7 } }, { total: 0, byCategory: {} }), /share the lead/);
  assert.match(insight({ ...stats, total: 0 }, previous), /No tickets/);
  assert.match(insight({ ...stats, byCategory: { unclassified: 14 } }, previous), /None/);
});

test("recommendations follow queue conditions without adding overlapping counts", () => {
  assert.match(recommendation(stats), /Assign/);
  assert.match(recommendation({ ...stats, attention: { negativeActive: 1, review: 2 } }), /negative sentiment/);
  assert.match(recommendation({ ...stats, attention: { review: 1 } }), /uncertain/);
  assert.match(recommendation({ ...stats, attention: {} }), /No tickets match/);
});

test("team ordering preserves the input and displays short durations", () => {
  const agents = [{ name: "Bob", resolved: 1 }, { name: "Asha", resolved: 3 }];
  assert.equal(sortAgents(agents, "resolved")[0].name, "Asha");
  assert.equal(agents[0].name, "Bob");
  assert.equal(duration(0), "<1m");
  assert.equal(duration(24), "24m");
  assert.equal(duration(71), "1h 11m");
});

test("CSV includes both periods, daily counts and safe agent names, excluding raw tickets and IDs", () => {
  const agent = { userId: "private-id", name: ' =SUM(1,2)"', assigned: 1, resolved: 0, unresolved: 1, averageResolutionMinutes: null };
  const csv = reportCsv({ stats: { ...stats, subject: "private-subject" }, previous,
    daily: [{ date: "2026-04-02", created: 3, resolved: 2 }], team: { agents: [agent], unattributedResolutions: 1 } });
  assert.match(csv, /"Previous","Category","billing"/);
  assert.match(csv, /"Activity","Created".*,3,"tickets"/);
  assert.ok(csv.includes('"\' =SUM(1,2)"""'));
  assert.match(csv, /"Average resolution".*,,"minutes"/);
  assert.doesNotMatch(csv, /private-id|private-subject/);
});
