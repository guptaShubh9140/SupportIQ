import { categories, sentiments } from "../classification/examples.js";
import { Schema, model, type InferSchemaType } from "mongoose";

export const statuses = ["open", "in_progress", "pending", "resolved", "closed"] as const;
export const priorities = ["low", "medium", "high", "urgent"] as const;

const classificationSchema = new Schema({
  category: { type: String, required: true, enum: categories },
  suggestedPriority: { type: String, required: true, enum: priorities },
  sentiment: { type: String, required: true, enum: sentiments },
  needsReview: { type: Boolean, required: true },
  model: { type: String, required: true },
  classifiedAt: { type: Date, required: true },
}, { _id: false });

const slaSchema = new Schema({
  cycle: { type: Schema.Types.ObjectId, required: true },
  priority: { type: String, required: true, enum: priorities },
  startedAt: { type: Date, required: true },
  replyDueAt: { type: Date, required: true },
  resolutionDueAt: { type: Date, required: true },
  firstReplyAt: { type: Date, default: null },
  replyEscalatedAt: { type: Date, default: null },
  resolutionEscalatedAt: { type: Date, default: null },
  pending: [{ type: String, enum: ["reply", "resolution"] }],
}, { _id: false });

const feedbackSchema = new Schema({
  rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  comment: { type: String, maxlength: 1000, default: "" },
  submittedAt: { type: Date, required: true },
  resolver: { type: Schema.Types.ObjectId, ref: "User", default: null },
  sentiment: { type: String, enum: sentiments, default: null },
  needsReview: { type: Boolean, required: true },
}, { _id: false });

const ticketSchema = new Schema({
  feedback: { type: feedbackSchema, select: false },
  sla: { type: slaSchema },
  organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, immutable: true },
  chatId: { type: Schema.Types.ObjectId, ref: "SupportChat", immutable: true },
  createdBy: { type: Schema.Types.ObjectId, required: true, immutable: true,
    ref: function(this: { chatId?: unknown; requesterId?: unknown }) { return this.chatId && !this.requesterId ? "SupportChat" : "User"; } },
  requesterId: { type: Schema.Types.ObjectId, ref: "User", immutable: true },
  requesterEmail: { type: String, required: function(this: { chatId?: unknown }) { return !this.chatId; }, lowercase: true, trim: true, maxlength: 254 },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 10000 },
  status: { type: String, enum: statuses, required: true, default: "open" },
  priority: { type: String, enum: priorities, required: true, default: "medium" },
  classification: { type: classificationSchema },
  // Treat pre-classifier tickets as manual to preserve existing staff decisions.
  prioritySource: { type: String, enum: ["manual", "model", "workflow"], default: "manual" },
  assigneeId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  resolvedAt: { type: Date, default: null },
  resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  closedAt: { type: Date, default: null },
}, { timestamps: true, autoCreate: false, autoIndex: false, optimisticConcurrency: true });

ticketSchema.index({ organizationId: 1, "feedback.submittedAt": -1, _id: -1 },
  { partialFilterExpression: { "feedback.submittedAt": { $exists: true } } });
ticketSchema.index({ createdAt: 1 });
ticketSchema.index({ chatId: 1 }, { sparse: true, unique: true });
ticketSchema.index({ organizationId: 1, updatedAt: -1, _id: -1 });
ticketSchema.index({ organizationId: 1, createdAt: -1, _id: -1 });
ticketSchema.index({ organizationId: 1, priority: 1, updatedAt: -1, _id: -1 });
ticketSchema.index({ organizationId: 1, resolvedAt: 1 });
ticketSchema.index({ organizationId: 1, requesterId: 1, _id: -1 });
ticketSchema.index({ organizationId: 1, status: 1, updatedAt: -1, _id: -1 });
ticketSchema.index({ organizationId: 1, assigneeId: 1, updatedAt: -1, _id: -1 });

ticketSchema.index({ organizationId: 1, "classification.category": 1, updatedAt: -1, _id: -1 });

ticketSchema.index({ status: 1, "sla.replyEscalatedAt": 1, "sla.firstReplyAt": 1, "sla.replyDueAt": 1 });
ticketSchema.index({ status: 1, "sla.resolutionEscalatedAt": 1, "sla.resolutionDueAt": 1 });
ticketSchema.index({ "sla.pending": 1 }, { sparse: true });

export type TicketFields = InferSchemaType<typeof ticketSchema>;
export const Ticket = model("Ticket", ticketSchema);
export async function initializeTicketModel() {
  await Ticket.createCollection();
  await Ticket.createIndexes();
}
