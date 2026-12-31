import { Schema, model } from "mongoose";
import { statuses } from "./ticket.model.js";

const options = { timestamps: true, autoIndex: false, autoCreate: false } as const;
const scope = {
  organizationId: { type: Schema.Types.ObjectId, required: true },
  recipientId: { type: Schema.Types.ObjectId, required: true },
  audience: { type: String, enum: ["staff", "customer"], required: true },
  mode: { type: String, enum: ["preview", "resend"], required: true },
} as const;

// The source notification (or the new ticket for a receipt) supplies the unique _id.
const job = new Schema({
  ...scope,
  ticketId: { type: Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ["receipt", "created", "assigned", "reply", "status", "sla_reply", "sla_resolution"], required: true },
  status: { type: String, enum: statuses },
  slaKey: String,
  state: { type: String, enum: ["queued", "previewed", "accepted", "failed", "skipped"], default: "queued", required: true },
  attempts: { type: Number, default: 0, required: true },
  availableAt: { type: Date, default: Date.now, required: true },
  providerId: String,
}, options);
job.index({ state: 1, availableAt: 1 });
job.index({ organizationId: 1, recipientId: 1, audience: 1, mode: 1, createdAt: -1 });
job.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 86400 });

const preference = new Schema({
  ...scope, enabled: { type: Boolean, required: true },
}, options);
preference.index({ organizationId: 1, recipientId: 1, audience: 1, mode: 1 }, { unique: true });

const challenge = new Schema({
  _id: { type: Schema.Types.ObjectId, required: true },
  address: { type: String, required: true },
  digest: { type: String, required: true },
  attempts: { type: Number, default: 0, required: true },
  expiresAt: { type: Date, required: true },
  resendAt: { type: Date, required: true },
}, options);
challenge.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailJob = model("EmailJob", job);
export const EmailPreference = model("EmailPreference", preference);
export const EmailChallenge = model("EmailChallenge", challenge);
export type Job = InstanceType<typeof EmailJob>;
export async function initializeEmailModels() {
  for (const collection of [EmailJob, EmailPreference, EmailChallenge]) {
    await collection.createCollection();
    await collection.createIndexes();
  }
}
