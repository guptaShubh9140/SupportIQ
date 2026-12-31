import { Ticket } from "../models/ticket.model.js";
import { TicketMessage } from "../models/ticket-message.model.js";
import { Organization } from "../models/organization.model.js";
import { notifyEscalation, ticketChanged } from "./notification.service.js";

const active = { $in: ["open", "in_progress", "pending"] as const };
type Milestone = "reply" | "resolution";

function due(milestone: Milestone, now: Date) {
  return milestone === "reply"
    ? { "sla.replyDueAt": { $lte: now }, "sla.firstReplyAt": null, "sla.replyEscalatedAt": null }
    : { "sla.resolutionDueAt": { $lte: now }, "sla.resolutionEscalatedAt": null };
}

async function escalate(ticket: Pick<InstanceType<typeof Ticket>, "_id" | "organizationId" | "sla">, milestone: Milestone, now: Date) {
  const sla = ticket.sla;
  if (!sla) return;
  if (milestone === "reply") {
    // A crash after saving a reply must not turn that reply into a false escalation.
    const first = await TicketMessage.findOne({
      organizationId: ticket.organizationId, ticketId: ticket._id, kind: "reply", sender: "staff",
      createdAt: { $gte: sla.startedAt },
    }).sort({ createdAt: 1 }).select("createdAt");
    if (first) {
      await Ticket.updateOne({ _id: ticket._id, "sla.cycle": sla.cycle, "sla.firstReplyAt": null },
        { $set: { "sla.firstReplyAt": first.createdAt } }, { timestamps: false });
      ticketChanged(ticket, false);
      return;
    }
  }

  // Claim the milestone and persist pending delivery in the same atomic write.
  const result = await Ticket.updateOne({
    _id: ticket._id, "sla.cycle": sla.cycle, status: active, ...due(milestone, now),
  }, {
    $set: { ["sla." + milestone + "EscalatedAt"]: now },
    $addToSet: { "sla.pending": milestone },
  });
  if (result.modifiedCount) ticketChanged(ticket, false);
}

export async function scanSla(now = new Date()) {
  const archived = (await Organization.find({ archivedAt: { $ne: null } }).select("_id").lean()).map(org => org._id);
  const scope = { organizationId: { $nin: archived }, status: active };
  let failures = 0;
  for (const milestone of ["reply", "resolution"] as const) {
    const cursor = Ticket.find({ ...scope, ...due(milestone, now) }).select("organizationId sla").cursor();
    for await (const ticket of cursor) {
      try { await escalate(ticket, milestone, now); }
      catch { failures++; }
    }
  }

  // A retry also drains notifications left pending by an interrupted earlier scan.
  const pending = Ticket.find({ ...scope, "sla.pending": { $in: ["reply", "resolution"] } })
    .select("organizationId sla assigneeId").cursor();
  for await (const ticket of pending) {
    if (!ticket.sla) continue;
    for (const milestone of ticket.sla.pending) {
      try {
        if (!await notifyEscalation(ticket, milestone)) continue;
        await Ticket.updateOne({ _id: ticket._id, "sla.cycle": ticket.sla.cycle },
          { $pull: { "sla.pending": milestone } }, { timestamps: false });
      } catch { failures++; }
    }
  }
  if (failures) throw new Error("Some SLA tasks failed and will be retried.");
}
