import { Types } from "mongoose";
import type { z } from "zod";
import { env } from "../config/env.js";
import { Subscription, Usage, type Account } from "../models/billing.model.js";
import { ApiError } from "../utils/api-error.js";
import { currentSubscription, effectivePlan, period, plans, type PaidPlan } from "./entitlements.js";
import { callback, checkoutPayment, createRemote, cycles, fetchRemote, gatewayError, online, planId, type Charge } from "./razorpay.js";

const conflict = () => new ApiError(409, "BILLING_CHANGED", "Refresh billing before continuing.");
const terminal = new Set(["cancelled", "expired", "completed"]);
const scope = (organizationId: Types.ObjectId) => ({ organizationId, mode: env.BILLING_MODE });

async function current(org: Types.ObjectId) {
  // A crash before the checkout ID was saved cannot have exposed that checkout to the browser.
  await Subscription.updateOne({ ...scope(org), open: true, status: "creating",
    createdAt: { $lt: new Date(Date.now() - 120000) } }, { $set: { open: false, status: "failed" }, $inc: { __v: 1 } });
  if (env.BILLING_MODE === "demo") {
    await Subscription.updateOne({ ...scope(org), open: true, currentEnd: { $lte: new Date() } },
      { $set: { open: false, status: "expired" } });
  }
  return currentSubscription(org);
}

export async function overview(org: Types.ObjectId) {
  const now = new Date();
  const { key, resetAt } = period(org, now);
  const [active, usage, recent] = await Promise.all([
    current(org), Usage.findById(key),
    Subscription.find({ ...scope(org), "receipts.0": { $exists: true } }).sort({ createdAt: -1 }).limit(12),
  ]);
  const receipts = recent.flatMap(sub => sub.receipts.map(r => ({
    plan: sub.plan, paymentId: r.paymentId, amount: r.amount, paidAt: r.paidAt,
  }))).sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime()).slice(0, 12);
  return {
    plans, cycles, mode: env.BILLING_MODE, plan: effectivePlan(active, now),
    usage: { staff: usage?.staff ?? 0, chat: usage?.chat ?? 0, resetAt },
    subscription: active ? {
      plan: active.plan, status: active.status, id: active.subscriptionId, currentEnd: active.currentEnd,
      cancelAtEnd: active.cancelAtEnd, paidCount: active.paidCount, amount: active.amount,
    } : null, receipts,
  };
}

async function save(account: Account) {
  try { await account.save(); }
  catch (error) {
    if ((error as Error).name === "VersionError" || (error as { code?: number }).code === 11000) throw conflict();
    throw error;
  }
}

export async function checkout(org: Types.ObjectId, plan: PaidPlan) {
  if (env.BILLING_MODE === "off") throw new ApiError(409, "BILLING_OFF", "Billing disabled.");
  let account = await current(org);
  if (account) {
    if (account.amount !== plans[plan].amount || account.plan !== plan || account.status !== "created" || !account.subscriptionId || !online()) throw conflict();
    // Resume checkout only while the provider still accepts the original authorization.
    await sync(account);
    if (account.status !== "created") throw conflict();
  } else {
    account = new Subscription({ ...scope(org), plan, amount: plans[plan].amount, planId: planId(plan) });
    await save(account);
    if (env.BILLING_MODE === "demo") {
      account.subscriptionId = "demo_" + account.id;
      account.status = "active";
      account.paidCount = 1;
      account.currentEnd = new Date(Date.now() + 30 * 86400000);
      account.receipts.push({ paymentId: "demo_" + account.id, amount: account.amount, paidAt: new Date() });
      await save(account);
      return { demo: true };
    }
    try {
      account.subscriptionId = await createRemote(account);
      account.status = "created";
      await save(account);
    } catch (err) {
      await Subscription.updateOne({ _id: account._id, status: "creating" }, { $set: { open: false, status: "failed" } });
      throw err;
    }
  }
  return { demo: false, subscriptionId: account.subscriptionId, keyId: env.RAZORPAY_KEY_ID };
}

// Provider state is authoritative. A late webhook cannot replay a stale status
// from its payload or re-open an already terminal subscription.
async function sync(account: Account, payment?: Charge, eventId?: string, cancel?: boolean) {
  if (eventId && account.events.includes(eventId)) return;
  if (payment && payment.amount !== account.amount) throw gatewayError();
  if (account.open) {
    const remote = await fetchRemote(account, cancel);
    account.status = remote.status;
    account.open = !terminal.has(remote.status);
    account.paidCount = remote.paid_count;
    account.currentEnd = remote.current_end ? new Date(remote.current_end * 1000) : null;
    if (cancel && account.open) {
      // Keep the confirmed cancellation even if a webhook races the document save.
      await Subscription.updateOne({ _id: account._id, open: true }, { $set: { cancelAtEnd: true } });
      account.cancelAtEnd = true;
    }
  }
  if (payment && !account.receipts.some(r => r.paymentId === payment.id)) {
    account.receipts.push({ paymentId: payment.id, amount: payment.amount, paidAt: new Date(payment.created_at * 1000) });
  }
  if (eventId) {
    account.events.push(eventId);
    if (account.events.length > 200) account.events.shift();
  }
  await save(account);
}

export async function verify(org: Types.ObjectId, input: z.infer<typeof callback>) {
  const account = await Subscription.findOne({ ...scope(org), subscriptionId: input.razorpay_subscription_id });
  if (!account || !account.open) throw conflict();
  const payment = await checkoutPayment(account, input);
  await sync(account, payment);
}

export async function reconcile(org: Types.ObjectId) {
  const account = await current(org);
  if (account?.subscriptionId && online()) await sync(account);
}

export async function cancelSubscription(org: Types.ObjectId, id: string, status: string) {
  const account = await current(org);
  if (!account || account.subscriptionId !== id || account.status !== status || account.cancelAtEnd) throw conflict();
  if (account.mode === "demo") {
    account.status = "cancelled";
    account.open = false;
    await save(account);
    return;
  }
  await sync(account);
  if (!account.open || account.status !== status) throw conflict();
  const atEnd = account.status === "active";
  await sync(account, undefined, undefined, atEnd);
  if (!atEnd && account.open) throw gatewayError();
}

export async function handleWebhook(id: string, eventId: string, payment?: Charge) {
  const account = await Subscription.findOne({ mode: env.BILLING_MODE, subscriptionId: id });
  if (account) await sync(account, payment, eventId);
}
