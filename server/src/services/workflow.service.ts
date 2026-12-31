import { Types } from "mongoose";
import { startSla } from "../config/sla.js";
import { Organization, type OrganizationDocument } from "../models/organization.model.js";
import { OrganizationMembership } from "../models/organization-membership.model.js";
import { Ticket } from "../models/ticket.model.js";
import { User } from "../models/user.model.js";
import { WorkflowRule, WorkflowRun } from "../models/workflow.model.js";
import { matches, type Rule } from "../validators/workflow.validator.js";
import { ticketChanged } from "./notification.service.js";

export async function eligibleAssignee(org: Pick<OrganizationDocument, "_id" | "ownerId">, id: string) {
  const member = org.ownerId.equals(id) || await OrganizationMembership.exists({
    organizationId: org._id, userId: id, status: "active", role: { $in: ["admin", "agent"] },
  });
  return Boolean(member && await User.exists({ _id: id, isActive: true }));
}

type Item = InstanceType<typeof Ticket>;

// Called once from each successful event write. Engine updates never emit another rule trigger.
export async function automate(ticket: Item, trigger: Rule["trigger"], reply?: string): Promise<Item> {
  if (ticket.status === "closed" || ticket.status === "resolved") return ticket;
  const { organizationId, _id: ticketId } = ticket;
  let result = ticket;
  try {
    const rules = await WorkflowRule.find({ organizationId, enabled: true, trigger }).sort({ order: 1 }).lean();
    const input = { text: reply ?? ticket.subject + "\n" + ticket.description, priority: ticket.priority,
      category: ticket.classification?.category, sentiment: ticket.classification?.sentiment };
    const rule = rules.find(candidate => matches(candidate, input));
    if (!rule) return ticket;
    const org = await Organization.findOne({ _id: organizationId, archivedAt: null }).select("ownerId slaPolicy");
    if (!org) return ticket;

    const run = { organizationId, ticketId, trigger, ruleId: rule._id, name: rule.name,
      revision: rule.revision, cycle: ticket.sla?.cycle };
    const actions: string[] = [];
    const fields: Record<string, unknown> = {};
    if (rule.assignTo) {
      if (ticket.assigneeId) actions.push("Existing assignee kept");
      else if (!await eligibleAssignee(org, rule.assignTo)) actions.push("Assignee unavailable");
      else {
        fields.assigneeId = new Types.ObjectId(rule.assignTo);
        actions.push("Assigned to staff");
      }
    }
    if (rule.setPriority) {
      if (ticket.prioritySource === "manual") actions.push("Manual priority kept");
      else if (ticket.priority === rule.setPriority) actions.push("Priority unchanged");
      else {
        fields.priority = rule.setPriority;
        fields.prioritySource = "workflow";
        actions.push("Priority set to " + rule.setPriority);
        // A reply changes urgency without extending an existing SLA.
        if (ticket.sla && trigger !== "customer_reply") {
          const sla = startSla(org.slaPolicy, rule.setPriority, ticket.sla.startedAt);
          fields["sla.priority"] = sla.priority;
          fields["sla.replyDueAt"] = sla.replyDueAt;
          fields["sla.resolutionDueAt"] = sla.resolutionDueAt;
        }
      }
    }
    const changed = Object.keys(fields).length > 0;
    if (changed) {
      const saved = await Ticket.findOneAndUpdate({ _id: ticketId, organizationId, __v: ticket.__v, status: ticket.status },
        { $set: fields, $inc: { __v: 1 } }, { returnDocument: "after", runValidators: true });
      if (!saved) {
        await WorkflowRun.create({ ...run, state: "skipped", detail: "Concurrent ticket change" });
        return await Ticket.findOne({ _id: ticketId, organizationId }) ?? ticket;
      }
      result = saved;
      if (trigger === "customer_reply") ticketChanged(saved, false);
    }
    const dueAt = rule.followUpMinutes ? new Date(Date.now() + rule.followUpMinutes * 60000) : undefined;
    if (dueAt) actions.push("Follow-up in " + rule.followUpMinutes + " min");
    await WorkflowRun.create({ ...run, detail: actions.join(" / "), state: dueAt ? "scheduled" : changed ? "applied" : "skipped",
      dueAt, availableAt: dueAt });
  } catch {
    // The original request already succeeded. Returning a failure would invite a duplicate submission.
    console.error("Workflow execution interrupted", ticketId.toString());
  }
  return result;
}
