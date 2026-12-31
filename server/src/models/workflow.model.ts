import { Schema, model } from "mongoose";
import type { Rule } from "../validators/workflow.validator.js";
import type { Types } from "mongoose";

const id = { type: Schema.Types.ObjectId, required: true } as const;
const options = { autoIndex: false, autoCreate: false, timestamps: true } as const;
type StoredRule = Rule & { organizationId: Types.ObjectId; revision: number; updatedBy: Types.ObjectId };
const ruleSchema = new Schema<StoredRule>({
  organizationId: id, updatedBy: id, revision: { type: Number, default: 1 },
  name: String, order: Number, enabled: Boolean, trigger: String, keywords: [String],
  category: String, sentiment: String, priority: String, assignTo: String, setPriority: String, followUpMinutes: Number,
}, options);
// A unique position also bounds the number of rules per organization.
ruleSchema.index({ organizationId: 1, order: 1 }, { unique: true });
export const WorkflowRule = model("WorkflowRule", ruleSchema);

const runSchema = new Schema({
  organizationId: id, ticketId: id, ruleId: id, revision: Number,
  trigger: { type: String, required: true }, name: { type: String, required: true },
  detail: { type: String, required: true },
  state: { type: String, enum: ["applied", "skipped", "scheduled", "delivered", "cancelled", "failed"], required: true },
  cycle: Schema.Types.ObjectId, dueAt: Date, availableAt: Date,
  attempts: { type: Number, default: 0 },
}, options);
runSchema.index({ organizationId: 1, _id: -1 });
runSchema.index({ state: 1, availableAt: 1 });
export const WorkflowRun = model("WorkflowRun", runSchema);

export async function initializeWorkflows() {
  await WorkflowRule.createCollection();
  await WorkflowRule.createIndexes();
  await WorkflowRun.createCollection();
  await WorkflowRun.createIndexes();
}
