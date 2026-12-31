import type { Types } from "mongoose";
import { categories, sentiments } from "../classification/examples.js";
import { priorities, statuses, Ticket } from "../models/ticket.model.js";
import { User } from "../models/user.model.js";
import { dateLabel, dayMs, type AnalyticsRange, type Segment } from "../validators/analytics.validator.js";

type Count = { _id: string; count: number };
type Totals = { total: number; resolved: number; unassigned: number; averageMs: number | null; samples: number };
type Breakdown = {
  totals: Totals[];
  status: Count[];
  priority: Count[];
  category: Count[];
  sentiment: Count[];
  urgentUnassigned: { count: number }[];
  negativeActive: { count: number }[];
  review: { count: number }[];
};

const finished = { $in: ["$status", ["resolved", "closed"]] };
const validTime = { $and: [
  finished, { $eq: [{ $type: "$resolvedAt" }, "date"] }, { $gte: ["$resolvedAt", "$createdAt"] },
] };
const timing = {
  averageMs: { $avg: { $cond: [validTime, { $subtract: ["$resolvedAt", "$createdAt"] }, null] } },
  samples: { $sum: { $cond: [validTime, 1, 0] } },
};
const totals = {
  total: { $sum: 1 },
  resolved: { $sum: { $cond: [finished, 1, 0] } },
  unassigned: { $sum: { $cond: [{ $eq: [{ $ifNull: ["$assigneeId", null] }, null] }, 1, 0] } },
  ...timing,
};
const duration = (ms: number | null) => ms === null ? null : Math.round(ms / 600) / 100;
const rate = (resolved: number, total: number) => total ? Math.round(10000 * resolved / total) / 100 : null;
const between = (range: AnalyticsRange) => ({ $gte: range.start, $lt: range.end });

function counts(labels: readonly string[], rows: Count[]) {
  const values = new Map(rows.map(row => [row._id, row.count]));
  return Object.fromEntries(labels.map(label => [label, values.get(label) ?? 0]));
}

// Share the exact filters between headline counts and their ticket lists.
const active = { status: { $in: ["open", "pending", "in_progress"] as const } };
const attention = {
  urgentUnassigned: { ...active, priority: { $in: ["high", "urgent"] as const }, assigneeId: null },
  negativeActive: { ...active, "classification.sentiment": "negative" as const },
  review: { "classification.needsReview": true },
};

export async function segmentTickets(organizationId: Types.ObjectId, range: AnalyticsRange, segment: Segment, page: number) {
  const limit = 10;
  const match = segment.group === "priority" ? { priority: segment.value } :
    segment.group === "category" || segment.group === "sentiment" ?
      { ["classification." + segment.group]: segment.value === "unclassified" ? null : segment.value } :
      attention[segment.group];
  const filter = { organizationId, createdAt: between(range), ...match };
  const [tickets, total] = await Promise.all([
    Ticket.find(filter).select("subject priority status createdAt").sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Ticket.countDocuments(filter),
  ]);
  return {
    tickets: tickets.map(({ _id, subject, status, priority, createdAt }) => ({ id: _id, subject, status, priority, createdAt })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function overview(organizationId: Types.ObjectId, range: AnalyticsRange) {
  const group = (field: string) => [{ $group: { _id: { $ifNull: [field, "unclassified"] }, count: { $sum: 1 } } }];
  const [data] = await Ticket.aggregate<Breakdown>([
    { $match: { organizationId, createdAt: between(range) } },
    { $facet: {
      totals: [{ $group: { _id: null, ...totals } }],
      urgentUnassigned: [{ $match: attention.urgentUnassigned }, { $count: "count" }],
      negativeActive: [{ $match: attention.negativeActive }, { $count: "count" }],
      review: [{ $match: attention.review }, { $count: "count" }],
      status: group("$status"), priority: group("$priority"),
      category: group("$classification.category"), sentiment: group("$classification.sentiment"),
    } },
  ]);
  const stats = data?.totals[0] ?? { total: 0, resolved: 0, unassigned: 0, averageMs: null, samples: 0 };
  return {
    total: stats.total, resolved: stats.resolved, unresolved: stats.total - stats.resolved,
    unassigned: stats.unassigned, resolutionRatePercent: rate(stats.resolved, stats.total),
    averageResolutionMinutes: duration(stats.averageMs), resolutionTimeSamples: stats.samples,
    attention: {
      urgentUnassigned: data?.urgentUnassigned[0]?.count ?? 0,
      negativeActive: data?.negativeActive[0]?.count ?? 0,
      review: data?.review[0]?.count ?? 0,
    },
    byStatus: counts(statuses, data?.status ?? []),
    byPriority: counts(priorities, data?.priority ?? []),
    byCategory: counts([...categories, "unclassified"], data?.category ?? []),
    bySentiment: counts([...sentiments, "unclassified"], data?.sentiment ?? []),
  };
}

export async function trends(organizationId: Types.ObjectId, range: AnalyticsRange) {
  async function daily(field: "createdAt" | "resolvedAt") {
    const rows = await Ticket.aggregate<Count>([
      { $match: { organizationId, [field]: between(range), ...(field === "resolvedAt" && { $expr: validTime }) } },
      { $group: { _id: { $dateToString: { date: "$" + field, format: "%Y-%m-%d", timezone: "UTC" } }, count: { $sum: 1 } } },
    ]);
    return new Map(rows.map(row => [row._id, row.count]));
  }
  const [created, resolved] = await Promise.all([daily("createdAt"), daily("resolvedAt")]);
  return { daily: Array.from({ length: range.days }, (_, index) => {
    const date = dateLabel(new Date(range.start.getTime() + index * dayMs));
    return { date, created: created.get(date) ?? 0, resolved: resolved.get(date) ?? 0 };
  }) };
}

export async function agentPerformance(organizationId: Types.ObjectId, range: AnalyticsRange) {
  // Assignment can change after resolution. Attribute each metric to its own user.
  const [assignments, resolutions] = await Promise.all([
    Ticket.aggregate<{ _id: string; assigned: number; unresolved: number }>([
      { $match: { organizationId, createdAt: between(range), assigneeId: { $ne: null } } },
      { $group: { _id: { $toString: "$assigneeId" }, assigned: { $sum: 1 },
        unresolved: { $sum: { $cond: [finished, 0, 1] } } } },
    ]),
    Ticket.aggregate<{ _id: string | null; resolved: number; averageMs: number | null }>([
      { $match: { organizationId, resolvedAt: between(range), $expr: validTime } },
      { $group: { _id: { $toString: "$resolvedBy" }, resolved: { $sum: 1 }, ...timing } },
    ]),
  ]);
  const workload = new Map(assignments.map(row => [row._id, row]));
  const completed = new Map(resolutions.map(row => [row._id, row]));
  const ids = new Set([...workload.keys(), ...resolutions.flatMap(row => row._id ? [row._id] : [])]);
  const users = await User.find({ _id: { $in: [...ids] } }).select("name").lean();
  const names = new Map(users.map(user => [user._id.toString(), user.name]));
  const agents = [...ids].sort().map(userId => ({
    userId, name: names.get(userId) ?? null,
    assigned: workload.get(userId)?.assigned ?? 0,
    unresolved: workload.get(userId)?.unresolved ?? 0,
    resolved: completed.get(userId)?.resolved ?? 0,
    averageResolutionMinutes: duration(completed.get(userId)?.averageMs ?? null),
  }));
  return { agents, unattributedResolutions: completed.get(null)?.resolved ?? 0 };
}
