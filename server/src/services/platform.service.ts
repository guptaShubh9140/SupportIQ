import { Types } from "mongoose";
import type { z } from "zod";
import { env } from "../config/env.js";
import { AdminEvent } from "../models/admin-event.model.js";
import { Subscription } from "../models/billing.model.js";
import { Organization } from "../models/organization.model.js";
import { Session } from "../models/session.model.js";
import { Ticket } from "../models/ticket.model.js";
import { User, type UserDocument } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import type { auditQuery, subscriptionsQuery, workspaceQuery } from "../validators/admin.validator.js";
import { dateLabel, dayMs } from "../validators/analytics.validator.js";
import { getPlatformOverview, searchFields } from "./admin.service.js";
import { checkArchiveBilling } from "./organization.service.js";
import { effectivePlan } from "./entitlements.js";

const conflict = () => new ApiError(409, "ADMIN_CONFLICT", "Status changed. Refresh and retry.");
const pagination = (page: number, limit: number, total: number) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

type Intent = {
  target: "user" | "workspace"; targetId: Types.ObjectId; name: string;
  action: "suspend" | "reactivate" | "archive" | "restore"; reason: string;
};

// Standalone MongoDB has no multi-document transactions. Record the intent first.
// An interrupted write stays pending for review rather than reporting a false success.
async function audited(actor: UserDocument, intent: Intent, change: () => Promise<void>) {
  const event = await AdminEvent.create({ ...intent, actorId: actor._id, actor: actor.name });
  try {
    await change();
  } catch (error) {
    if (error instanceof ApiError) await AdminEvent.updateOne({ _id: event._id }, { $set: { outcome: "rejected" } });
    throw error;
  }
  await AdminEvent.updateOne({ _id: event._id }, { $set: { outcome: "applied" } });
}

export async function setUserAccess(actor: UserDocument, id: string, active: boolean, reason: string) {
  const user = await User.findById(id).select("name platformRole isActive");
  if (!user) throw new ApiError(404, "USER_NOT_FOUND", "Account not found.");
  if (user.platformRole !== "user" || user._id.equals(actor._id)) {
    throw new ApiError(403, "PROTECTED_ACCOUNT", "Platform administrators cannot be changed here.");
  }
  await audited(actor, { target: "user", targetId: user._id, name: user.name, action: active ? "reactivate" : "suspend", reason }, async () => {
    const updated = await User.findOneAndUpdate({ _id: id, isActive: !active, platformRole: "user" },
      { $set: { isActive: active }, $inc: { sessionVersion: 1 } }, { returnDocument: "after" });
    if (!updated) throw conflict();
    // Revocation is atomic with the status change, including sessions created by a concurrent login.
    await Session.deleteMany({ userId: id, $or: [{ sessionVersion: { $lt: updated.sessionVersion } }, { sessionVersion: { $exists: false } }] });
  });
}

export async function setWorkspaceAccess(actor: UserDocument, id: string, archived: boolean, reason: string) {
  const org = await Organization.findById(id).select("name");
  if (!org) throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Workspace not found.");
  await audited(actor, { target: "workspace", targetId: org._id, name: org.name, action: archived ? "archive" : "restore", reason }, async () => {
    if (archived) await checkArchiveBilling(org._id);
    const result = await Organization.updateOne({ _id: id, archivedAt: archived ? null : { $ne: null } },
      { $set: { archivedAt: archived ? new Date() : null, platformArchived: archived } });
    if (!result.modifiedCount) throw conflict();
  });
}

export async function workspaces({ page, limit, q, status }: z.infer<typeof workspaceQuery>) {
  const filter = { ...searchFields(q, ["name", "slug"]), ...(status && { archivedAt: status === "active" ? null : { $ne: null } }) };
  const [items, total] = await Promise.all([
    Organization.find(filter).select("name slug ownerId archivedAt platformArchived createdAt")
      .sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Organization.countDocuments(filter),
  ]);
  const [owners, plans] = await Promise.all([
    User.find({ _id: { $in: items.map(o => o.ownerId) } }).select("email").lean(),
    Subscription.find({ organizationId: { $in: items.map(o => o._id) }, mode: env.BILLING_MODE, open: true })
      .select("organizationId plan status currentEnd paidCount"),
  ]);
  const emails = new Map(owners.map(u => [String(u._id), u.email]));
  const tiers = new Map(plans.map(p => [String(p.organizationId), effectivePlan(p)]));
  return { workspaces: items.map(o => ({
    id: o._id, name: o.name, slug: o.slug, owner: emails.get(String(o.ownerId)) ?? "Unavailable",
    plan: tiers.get(String(o._id)) ?? "free", archived: !!o.archivedAt, platformArchived: !!o.platformArchived, createdAt: o.createdAt,
  })), pagination: pagination(page, limit, total) };
}

export async function events({ page, limit, target }: z.infer<typeof auditQuery>) {
  const filter = target ? { target } : {};
  const [rows, total] = await Promise.all([
    AdminEvent.find(filter).select("-__v -updatedAt").sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AdminEvent.countDocuments(filter),
  ]);
  return { events: rows, pagination: pagination(page, limit, total) };
}

export async function subscriptions({ page, limit, plan }: z.infer<typeof subscriptionsQuery>) {
  const mode = env.BILLING_MODE;
  const filter = { mode, ...(plan && { plan }) };
  const [rows, total] = await Promise.all([
    Subscription.find(filter).select("organizationId plan status amount cancelAtEnd currentEnd paidCount createdAt")
      .sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    Subscription.countDocuments(filter),
  ]);
  const orgs = await Organization.find({ _id: { $in: rows.map(r => r.organizationId) } }).select("name").lean();
  const names = new Map(orgs.map(o => [String(o._id), o.name]));
  return { mode, subscriptions: rows.map(r => ({ id: r._id, name: names.get(String(r.organizationId)) ?? "Unavailable",
    plan: r.plan, status: r.status === "active" && effectivePlan(r) === "free" ? "expired" : r.status,
    amount: r.amount, cancelAtEnd: r.cancelAtEnd, currentEnd: r.currentEnd, paidCount: r.paidCount, createdAt: r.createdAt,
  })), pagination: pagination(page, limit, total) };
}

export async function platformSummary(days: number) {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
  const during = { $gte: start, $lte: now };
  const mode = env.BILLING_MODE;
  const daily = [
    { $match: { createdAt: during } },
    { $group: { _id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d", timezone: "UTC" } }, total: { $sum: 1 } } },
  ];
  type Row = { _id: string; total: number };
  const [users, total, archived, tickets, activeTickets, registrations, created, plans, receipts] = await Promise.all([
    getPlatformOverview(), Organization.countDocuments(), Organization.countDocuments({ archivedAt: { $ne: null } }),
    Ticket.countDocuments(), Ticket.countDocuments({ status: { $in: ["open", "pending", "in_progress"] } }),
    User.aggregate<Row>(daily), Ticket.aggregate<Row>(daily),
    Subscription.aggregate<Row & { monthly: number }>([
      { $match: { mode, open: true, status: "active", paidCount: { $gt: 0 }, currentEnd: { $gt: now } } },
      { $group: { _id: "$plan", total: { $sum: 1 }, monthly: { $sum: "$amount" } } },
    ]),
    Subscription.aggregate<{ gross: number; count: number }>([
      { $match: { mode, "receipts.paidAt": during } }, { $unwind: "$receipts" },
      { $match: { "receipts.paidAt": during } }, { $group: { _id: null, gross: { $sum: "$receipts.amount" }, count: { $sum: 1 } } },
    ]),
  ]);
  const index = (rows: Row[]) => new Map(rows.map(r => [r._id, r.total]));
  const signups = index(registrations), volume = index(created), tiers = index(plans);
  const pro = tiers.get("pro") ?? 0, enterprise = tiers.get("enterprise") ?? 0;
  return { ...users, workspaces: total, archived, tickets, activeTickets, mode, days,
    plans: { free: Math.max(0, total - pro - enterprise), pro, enterprise },
    monthlyValue: plans.reduce((sum, p) => sum + p.monthly, 0),
    gross: receipts[0]?.gross ?? 0, captures: receipts[0]?.count ?? 0,
    daily: Array.from({ length: days }, (_, i) => {
      const date = dateLabel(new Date(start.getTime() + i * dayMs));
      return { date, users: signups.get(date) ?? 0, tickets: volume.get(date) ?? 0 };
    }),
  };
}
