import { Router } from "express";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { WorkflowRule, WorkflowRun } from "../models/workflow.model.js";
import { eligibleAssignee } from "../services/workflow.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { ticketId } from "../validators/ticket.validator.js";
import { historyQuery, revisionInput, ruleInput, ruleUpdate } from "../validators/workflow.validator.js";

export const workflowRouter = Router();
workflowRouter.use(requireOrganizationPermission("tickets:manage"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (organizationContext(req).organization.archivedAt) throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this workspace first.");
  if (!["GET", "HEAD"].includes(req.method) && !req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  }
  next();
});
const stale = () => new ApiError(409, "RULE_CHANGED", "The rule changed. Refresh the list and try again.");
workflowRouter.get("/", async (req, res) => {
  const rules = await WorkflowRule.find({ organizationId: organizationContext(req).organization._id })
    .select("-__v -updatedBy -organizationId").sort({ order: 1 }).lean();
  sendSuccess(res, "Workflow rules retrieved.", { rules });
});
workflowRouter.get("/history", async (req, res) => {
  const { page } = historyQuery.parse(req.query);
  const filter = { organizationId: organizationContext(req).organization._id };
  const limit = 15;
  const [runs, total] = await Promise.all([
    WorkflowRun.find(filter).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit)
      .select("ticketId name revision trigger detail state dueAt createdAt updatedAt").lean(),
    WorkflowRun.countDocuments(filter),
  ]);
  sendSuccess(res, "Workflow history retrieved.", { runs, pagination: { page, total, totalPages: Math.ceil(total / limit) } });
});
async function save(req: import("express").Request, res: import("express").Response) {
  const { organization, actorId } = organizationContext(req);
  const organizationId = organization._id;
  const editing = req.method === "PUT";
  const { rule, revision } = editing ? ruleUpdate.parse(req.body) : { rule: ruleInput.parse(req.body), revision: 0 };
  if (rule.enabled && rule.assignTo && !await eligibleAssignee(organization, rule.assignTo)) {
    throw new ApiError(400, "INVALID_ASSIGNEE", "Choose an active member of this workspace.");
  }
  try {
    const fields = { ...rule, updatedBy: actorId };
    const saved = editing ? await WorkflowRule.findOneAndUpdate(
      { organizationId, _id: ticketId.parse(req.params.ruleId), revision },
      { $set: fields, $inc: { revision: 1 } }, { returnDocument: "after", runValidators: true })
      : await WorkflowRule.create({ organizationId, ...fields });
    if (!saved) throw stale();
    sendSuccess(res, "Workflow saved.", { id: saved.id, revision: saved.revision }, editing ? 200 : 201);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiError(409, "RULE_ORDER", "Another rule uses this position. Choose a different number.");
    }
    throw error;
  }
}
workflowRouter.post("/", save);
workflowRouter.put("/:ruleId", save);
workflowRouter.delete("/:ruleId", async (req, res) => {
  const organizationId = organizationContext(req).organization._id;
  const { revision } = revisionInput.parse(req.body);
  const result = await WorkflowRule.deleteOne({ organizationId, _id: ticketId.parse(req.params.ruleId), revision });
  if (!result.deletedCount) throw stale();
  sendSuccess(res, "Workflow deleted.", { deleted: true });
});
