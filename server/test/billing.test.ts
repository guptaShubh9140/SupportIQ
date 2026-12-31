import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { parseEnv } from "../src/config/env.js";
import { Subscription } from "../src/models/billing.model.js";
import { effectivePlan, period } from "../src/services/entitlements.js";

test("Razorpay requires mode-specific credentials, distinct secrets and plans", () => {
  const settings = { ...process.env, BILLING_MODE: "test" };
  assert.equal(parseEnv(settings).BILLING_MODE, "test");
  assert.throws(() => parseEnv({ ...settings, BILLING_MODE: "live" }));
  assert.throws(() => parseEnv({ ...settings, RAZORPAY_KEY_SECRET: settings.RAZORPAY_WEBHOOK_SECRET }));
  assert.throws(() => parseEnv({ ...settings, RAZORPAY_ENTERPRISE_PLAN_ID: settings.RAZORPAY_PRO_PLAN_ID }));
});

test("paid access requires a current, paid and active subscription", () => {
  const now = new Date("2026-12-31T23:59:59Z");
  const end = period(new Types.ObjectId(), now).resetAt;
  assert.equal(end.toISOString(), "2027-01-01T00:00:00.000Z");
  const sub = new Subscription({ plan: "pro", status: "active", currentEnd: end, paidCount: 0 });
  assert.equal(effectivePlan(sub, now), "free");
  sub.paidCount = 1;
  assert.equal(effectivePlan(sub, now), "pro");
  assert.equal(effectivePlan(sub, end), "free");
  sub.status = "pending";
  assert.equal(effectivePlan(sub, now), "free");
});
