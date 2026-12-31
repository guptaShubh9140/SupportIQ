import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { states, type Account } from "../models/billing.model.js";
import { ApiError } from "../utils/api-error.js";
import { plans, type PaidPlan } from "./entitlements.js";

const subscriptionId = z.string().regex(/^sub_[a-zA-Z0-9]{1,80}$/);
const paymentId = z.string().regex(/^pay_[a-zA-Z0-9]{1,80}$/);
const timestamp = z.number().int().nonnegative();
const remote = z.object({
  id: subscriptionId, status: z.enum(states).exclude(["creating", "failed"]),
  plan_id: z.string(), quantity: z.literal(1), current_end: timestamp.nullish(), paid_count: z.number().int().nonnegative(),
});
const charge = z.object({
  id: paymentId, currency: z.literal("INR"), amount: z.number().int().positive(),
  status: z.literal("captured"), created_at: timestamp,
});
export type Charge = z.infer<typeof charge>;
export const callback = z.strictObject({
  razorpay_subscription_id: subscriptionId,
  razorpay_payment_id: paymentId,
  razorpay_signature: z.string().length(64),
});
export const cycles = 12;

export const online = () => env.BILLING_MODE === "test" || env.BILLING_MODE === "live";
export const gatewayError = () => new ApiError(502, "BILLING_PROVIDER", "Could not confirm the Razorpay operation.");
export function validSignature(bytes: Buffer | string, signature: string | undefined, secret: string | undefined) {
  if (!secret || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(bytes).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

async function request(path: string, data?: object) {
  if (!online() || !env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw gatewayError();
  try {
    const response = await fetch("https://api.razorpay.com/v1/" + path, {
      method: data ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(7000),
      headers: {
        Authorization: "Basic " + Buffer.from(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET).toString("base64"),
        "Content-Type": "application/json",
      },
      body: data && JSON.stringify(data),
    });
    if (!response.ok) { await response.body?.cancel(); throw gatewayError(); }
    return await response.json() as unknown;
  } catch { throw gatewayError(); }
}

export function planId(plan: PaidPlan) {
  if (!online()) return "demo_" + plan;
  return plan === "pro" ? env.RAZORPAY_PRO_PLAN_ID! : env.RAZORPAY_ENTERPRISE_PLAN_ID!;
}

export async function createRemote(account: Account) {
  // Check the provider catalog before exposing checkout. Never trust a client amount.
  const expected = z.object({
    id: z.literal(account.planId), period: z.literal("monthly"), interval: z.literal(1),
    item: z.object({ currency: z.literal("INR"), amount: z.literal(plans[account.plan].amount) }),
  });
  if (!expected.safeParse(await request("plans/" + account.planId)).success) {
    throw new ApiError(502, "BILLING_CATALOG", "Provider plan does not match the monthly price.");
  }
  const result = remote.safeParse(await request("subscriptions", {
    plan_id: account.planId, quantity: 1, total_count: cycles, customer_notify: 1,
    expire_by: Math.floor(Date.now() / 1000) + 86400, notes: { billing_ref: account._id.toString() },
  }));
  if (!result.success || result.data.plan_id !== account.planId || result.data.status !== "created") throw gatewayError();
  return result.data.id;
}

export async function fetchRemote(account: Account, cancel?: boolean) {
  const path = "subscriptions/" + account.subscriptionId;
  const result = remote.safeParse(await (cancel === undefined ? request(path) :
    request(path + "/cancel", { cancel_at_cycle_end: cancel })));
  if (!result.success || result.data.id !== account.subscriptionId || result.data.plan_id !== account.planId ||
    (result.data.status === "active" && (!result.data.current_end || !result.data.paid_count))) throw gatewayError();
  return result.data;
}

export async function checkoutPayment(account: Account, input: z.infer<typeof callback>) {
  if (!online() || !account.subscriptionId || input.razorpay_subscription_id !== account.subscriptionId ||
      !validSignature(input.razorpay_payment_id + "|" + account.subscriptionId, input.razorpay_signature, env.RAZORPAY_KEY_SECRET)) {
    throw new ApiError(400, "PAYMENT_SIGNATURE", "Payment verification failed.");
  }
  const result = charge.safeParse(await request("payments/" + input.razorpay_payment_id));
  if (!result.success || result.data.id !== input.razorpay_payment_id || result.data.amount !== account.amount) throw gatewayError();
  return result.data;
}

export function parseHook(raw: Buffer, signature?: string) {
  if (!online() || !Buffer.isBuffer(raw) || !validSignature(raw, signature, env.RAZORPAY_WEBHOOK_SECRET)) {
    throw new ApiError(400, "WEBHOOK_SIGNATURE", "Invalid webhook signature.");
  }
  let value: unknown;
  try { value = JSON.parse(raw.toString("utf8")); }
  catch { throw new ApiError(400, "INVALID_WEBHOOK", "Invalid webhook."); }
  const event = z.object({ event: z.string() }).parse(value).event;
  if (!event.startsWith("subscription.")) return null;
  const { payload } = z.object({ payload: z.object({
    subscription: z.object({ entity: z.object({ id: subscriptionId }) }),
    payment: z.object({ entity: z.unknown() }).nullish(),
  }) }).parse(value);
  return {
    id: payload.subscription.entity.id,
    payment: event === "subscription.charged" ? charge.parse(payload.payment?.entity) : undefined,
  };
}
