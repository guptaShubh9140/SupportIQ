import { Organization } from "./models/organization.model.js";
import { Ticket } from "./models/ticket.model.js";
import { WorkflowRule, WorkflowRun } from "./models/workflow.model.js";
import { eligibleAssignee } from "./services/workflow.service.js";
import { notifyFollowUp } from "./services/notification.service.js";

async function deliver(run: InstanceType<typeof WorkflowRun>) {
  const { organizationId, ticketId, ruleId, revision } = run;
  const [org, ticket, enabled] = await Promise.all([
    Organization.findOne({ _id: organizationId, archivedAt: null }).select("ownerId"),
    Ticket.findOne({ organizationId, _id: ticketId, status: { $in: ["open", "in_progress", "pending"] } })
      .select("assigneeId sla.cycle"),
    WorkflowRule.exists({ organizationId, _id: ruleId, revision, enabled: true }),
  ]);
  if (!org) return "Workspace unavailable";
  if (!enabled) return "Rule changed or disabled";
  if (!ticket || (run.cycle && !run.cycle.equals(ticket.sla?.cycle))) return "Ticket no longer in this work cycle";
  const assignee = ticket.assigneeId;
  const recipient = assignee && await eligibleAssignee(org, assignee.toString()) ? assignee : org.ownerId;
  if (recipient.equals(org.ownerId) && !await eligibleAssignee(org, org.ownerId.toString())) return "No active recipient";
  await notifyFollowUp(run._id, organizationId, ticketId, recipient);
  return null;
}

export async function scanFollowUps(now = new Date()) {
  for (let i = 0; i < 50; i++) {
    // Lease work and reuse the run ID for notification delivery across retries and restarts.
    const run = await WorkflowRun.findOneAndUpdate({ state: "scheduled", availableAt: { $lte: now } },
      { $set: { availableAt: new Date(now.getTime() + 120000) }, $inc: { attempts: 1 } },
      { sort: { availableAt: 1 }, returnDocument: "after" });
    if (!run) return;
    const claim = { _id: run._id, state: "scheduled" as const, attempts: run.attempts };
    try {
      const reason = await deliver(run);
      await WorkflowRun.updateOne(claim, { $set: { state: reason ? "cancelled" : "delivered",
        detail: reason ? run.detail + " / " + reason : run.detail } });
    } catch {
      if (run.attempts >= 5) await WorkflowRun.updateOne(claim, { $set: { state: "failed" } });
      console.error("Unable to deliver follow-up", run._id.toString());
    }
  }
}

export function startWorkflowWorker() {
  let pending: Promise<void> | undefined;
  function tick() {
    if (!pending) pending = scanFollowUps().catch(() => console.error("Follow-up scan failed."))
      .finally(() => { pending = undefined; });
  }
  const timer = setInterval(tick, 15000);
  timer.unref();
  tick();
  return async () => { clearInterval(timer); await pending; };
}
