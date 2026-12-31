import { Schema, model } from "mongoose";
import { statuses } from "./ticket.model.js";

const schema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, required: true, ref: "Organization" },
  recipientId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
  audience: { type: String, enum: ["staff", "customer"], required: true },
  ticketId: { type: Schema.Types.ObjectId, required: true, ref: "Ticket" },
  kind: { type: String, enum: ["created", "assigned", "reply", "status", "sla_reply", "sla_resolution", "follow_up"], required: true },
  status: { type: String, enum: statuses },
  slaKey: { type: String },
  readAt: { type: Date, default: null },
}, { timestamps: true, autoIndex: false, autoCreate: false });

schema.index({ organizationId: 1, recipientId: 1, audience: 1, _id: -1 });
schema.index({ organizationId: 1, recipientId: 1, audience: 1, readAt: 1 });
schema.index({ recipientId: 1, slaKey: 1 }, { unique: true, partialFilterExpression: { slaKey: { $exists: true } } });
export const Notification = model("Notification", schema);
export async function initializeNotificationModel() {
  await Notification.createCollection();
  await Notification.createIndexes();
}
