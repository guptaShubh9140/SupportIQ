import type { Types } from "mongoose";
import { env } from "../config/env.js";
import { Subscription, Usage, type Account } from "../models/billing.model.js";
import { ApiError } from "../utils/api-error.js";

// Prices are integer paise. Limits are pooled across a workspace per UTC calendar month.
export const plans = {
  free: { name: "Free", amount: 0, staff: 50, chat: 100 },
  pro: { name: "Pro", amount: 99900, staff: 1000, chat: 2500 },
  enterprise: { name: "Enterprise", amount: 399900, staff: 10000, chat: 25000 },
} as const;
export type PaidPlan = Exclude<keyof typeof plans, "free">;

export function effectivePlan(account: Account | null, now = new Date()) {
  if (account?.status === "active" && account.paidCount > 0 && account.currentEnd && account.currentEnd > now) {
    return account.plan;
  }
  return "free";
}

export function period(organizationId: Types.ObjectId, now: Date) {
  return {
    key: [organizationId, env.BILLING_MODE, now.toISOString().slice(0, 7)].join("/"),
    resetAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

export async function currentSubscription(organizationId: Types.ObjectId) {
  return Subscription.findOne({ organizationId, mode: env.BILLING_MODE, open: true });
}

export async function consume(organizationId: Types.ObjectId, metric: "staff" | "chat") {
  const now = new Date();
  const plan = effectivePlan(await currentSubscription(organizationId), now);
  const limit = plans[plan][metric];
  const { key } = period(organizationId, now);
  // The _id index handles concurrent first requests. The conditional increment
  // lets only one caller use the final available request.
  await Usage.updateOne({ _id: key }, { $setOnInsert: { staff: 0, chat: 0 } }, { upsert: true });
  const result = await Usage.updateOne({ _id: key, [metric]: { $lt: limit } }, { $inc: { [metric]: 1 } });
  if (!result.modifiedCount && metric === "staff") {
    throw new ApiError(429, "PLAN_LIMIT", "Monthly staff assistance limit reached.");
  }
  return !!result.modifiedCount;
}
