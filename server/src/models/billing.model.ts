import { Schema, model } from "mongoose";

export const states = ["creating", "created", "authenticated", "active", "pending", "paused", "halted",
  "cancelled", "completed", "expired", "failed"] as const;
const receipt = new Schema({
  paymentId: { type: String, required: true },
  amount: { type: Number, required: true },
  paidAt: { type: Date, required: true },
}, { _id: false });
const subscription = new Schema({
  organizationId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  mode: { type: String, enum: ["demo", "test", "live", "off"], required: true, immutable: true },
  plan: { type: String, enum: ["pro", "enterprise"], required: true, immutable: true },
  amount: { type: Number, required: true, immutable: true },
  planId: { type: String, required: true, immutable: true },
  subscriptionId: String,
  status: { type: String, enum: states, required: true, default: "creating" },
  open: { type: Boolean, required: true, default: true },
  currentEnd: Date,
  cancelAtEnd: { type: Boolean, required: true, default: false },
  paidCount: { type: Number, required: true, default: 0 },
  receipts: { type: [receipt], default: [] },
  events: { type: [String], default: [] },
}, { timestamps: true, optimisticConcurrency: true, autoIndex: false, autoCreate: false });

// Reserve one open checkout per workspace, including concurrent browser tabs.
subscription.index({ organizationId: 1, mode: 1 }, { unique: true, partialFilterExpression: { open: true } });
subscription.index({ subscriptionId: 1, mode: 1 }, { unique: true, partialFilterExpression: { subscriptionId: { $exists: true } } });
subscription.index({ organizationId: 1, mode: 1, createdAt: -1 });
subscription.index({ mode: 1, _id: -1 });
const usage = new Schema({
  _id: { type: String, required: true },
  staff: { type: Number, default: 0, required: true },
  chat: { type: Number, default: 0, required: true },
}, { autoIndex: false, autoCreate: false });

export const Subscription = model("Subscription", subscription);
export const Usage = model("BillingUsage", usage);
export type Account = InstanceType<typeof Subscription>;
export async function initializeBilling() {
  await Subscription.createCollection();
  await Subscription.createIndexes();
  await Usage.createCollection();
}
