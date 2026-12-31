import { startSla } from "../config/sla.js";
import { classifyTicket } from "../classification/classifier.js";
import { notify, ticketChanged } from "../services/notification.service.js";
import { Types, type HydratedDocument } from "mongoose";
import { hasOrganizationPermission } from "../config/organization-permissions.js";
import type { OrganizationContext } from "../middlewares/organization.middleware.js";
import { automate, eligibleAssignee } from "./workflow.service.js";
import { Ticket, type TicketFields } from "../models/ticket.model.js";
import { ApiError } from "../utils/api-error.js";
import type { TicketInput, TicketPatch, TicketQuery } from "../validators/ticket.validator.js";

function scope(ctx: OrganizationContext) {
  if (ctx.organization.archivedAt) {
    throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this organization before accessing tickets.");
  }
  return { organizationId: ctx.organization._id };
}

function view(ticket: HydratedDocument<TicketFields>) {
  return publicTicket(ticket.toObject());
}

function publicTicket(row: TicketFields & { _id: Types.ObjectId; __v?: number }) {
  const { _id, __v, feedback: _feedback, ...fields } = row;
  return { id: _id.toString(), ...fields, requesterEmail: fields.requesterEmail ?? "Website visitor" };
}

export function initialClassification(input: Pick<TicketInput, "subject" | "description" | "priority">) {
  const classification = classifyTicket(input);
  return {
    classification,
    priority: input.priority ?? classification.suggestedPriority,
    prioritySource: input.priority ? "manual" as const : "model" as const,
  };
}

export async function createTicket(ctx: OrganizationContext, input: TicketInput) {
  if (input.assigneeId) {
    if (!hasOrganizationPermission(ctx.role, "tickets:manage")) {
      throw new ApiError(403, "FORBIDDEN", "Only managers can assign tickets on creation.");
    }
    await checkAssignee(ctx, new Types.ObjectId(input.assigneeId));
  }
  const initial = initialClassification(input);
  const ticket = await automate(await Ticket.create({ ...input, ...initial, ...scope(ctx), createdBy: ctx.actorId,
    sla: startSla(ctx.organization.slaPolicy, initial.priority) }), "created");
  ticketChanged(ticket, false);
  await notify(ticket, ctx.actorId, "created");
  return view(ticket);
}

const active = { status: { $in: ["open", "in_progress", "pending"] as const } };
const important = { priority: { $in: ["high", "urgent"] as const } };

function queueFilters(ctx: OrganizationContext) {
  return {
    mine: { ...active, assigneeId: ctx.actorId },
    unassigned: { ...active, assigneeId: null },
    urgent: { ...active, ...important },
  };
}

export async function queueCounts(ctx: OrganizationContext) {
  const base = scope(ctx);
  const queues = queueFilters(ctx);
  const count = (view: keyof typeof queues) => Ticket.countDocuments({ ...base, ...queues[view] });
  const [mine, unassigned, urgent] = await Promise.all([count("mine"), count("unassigned"), count("urgent")]);
  return { mine, unassigned, urgent };
}

export async function listCustomers(ctx: OrganizationContext, { page, limit }: Pick<TicketQuery, "page" | "limit">) {
  const [result] = await Ticket.aggregate<{
    customers: { email: string; total: number; unresolved: number; latestId: Types.ObjectId }[];
    totals: { count: number }[];
  }>([
    { $match: { ...scope(ctx), requesterEmail: { $exists: true } } },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $group: {
      _id: "$requesterEmail", latestId: { $first: "$_id" }, latest: { $first: "$updatedAt" },
      total: { $sum: 1 }, unresolved: { $sum: { $cond: [{ $in: ["$status", active.status.$in] }, 1, 0] } },
    } },
    { $sort: { latest: -1, _id: 1 } },
    { $facet: {
      customers: [{ $skip: (page - 1) * limit }, { $limit: limit },
        { $project: { _id: 0, email: "$_id", total: 1, unresolved: 1, latestId: 1 } }],
      totals: [{ $count: "count" }],
    } },
  ]);
  const total = result?.totals[0]?.count ?? 0;
  return { customers: result?.customers ?? [], pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function listTickets(ctx: OrganizationContext, query: TicketQuery) {
  const { page, limit, priority, status, assigneeId, q } = query;
  // Treat search terms literally, including characters like + and parentheses.
  const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const shortId = q?.match(/^#([a-f0-9]{6,24})$/i)?.[1];
  const filter = {
    ...scope(ctx),
    ...((query.view || query.sla) && { $and: [
      ...(query.view ? [queueFilters(ctx)[query.view]] : []),
      ...(query.sla ? [{ ...active, $or: [
        { "sla.replyEscalatedAt": { $ne: null } }, { "sla.resolutionEscalatedAt": { $ne: null } },
      ] }] : []),
    ] }),
    ...(query.category && { "classification.category": query.category }),
    ...(query.sentiment && { "classification.sentiment": query.sentiment }),
    ...(query.needsReview && { "classification.needsReview": query.needsReview === "true" }),
    ...(priority && { priority }),
    ...(status && { status }),
    ...(assigneeId && { assigneeId: assigneeId === "me" ? ctx.actorId :
      assigneeId === "unassigned" ? null : new Types.ObjectId(assigneeId) }),
    ...(shortId ? { $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: shortId.toLowerCase() + "$" } } } :
      pattern && { $or: [{ subject: pattern }, { description: pattern }, { requesterEmail: pattern }] }),
  };
  const [tickets, total] = await Promise.all([
    Ticket.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Ticket.countDocuments(filter),
  ]);
  return { tickets: tickets.map(publicTicket), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function findTicket(ctx: OrganizationContext, id: string) {
  const ticket = await Ticket.findOne({ ...scope(ctx), _id: id });
  if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");
  return ticket;
}

export async function getTicket(ctx: OrganizationContext, id: string) {
  return view(await findTicket(ctx, id));
}

async function checkAssignee(ctx: OrganizationContext, userId: Types.ObjectId) {
  if (!await eligibleAssignee(ctx.organization, userId.toString())) {
    throw new ApiError(400, "INVALID_ASSIGNEE", "Choose an active member of this organization.");
  }
}

export async function updateTicket(ctx: OrganizationContext, id: string, input: TicketPatch | "classify") {
  const ticket = await findTicket(ctx, id);
  const manager = hasOrganizationPermission(ctx.role, "tickets:manage");
  if (input === "classify" && !manager) throw new ApiError(403, "FORBIDDEN", "Manager access required.");
  const patch: TicketPatch = input === "classify" ? {} : input;
  if (!manager) {
    const claim = !ticket.assigneeId && patch.assigneeId && ctx.actorId.equals(patch.assigneeId) &&
      ticket.status !== "closed" && ticket.status !== "resolved";
    const work = ticket.assigneeId?.equals(ctx.actorId) && patch.status && ticket.status !== "closed";
    if (Object.keys(patch).length !== 1 || !(claim || work)) {
      throw new ApiError(403, "FORBIDDEN", "Agents can claim unassigned tickets or update the status of their own tickets.");
    }
  }
  if (ticket.status === "closed" && (patch.status !== "open" || Object.keys(patch).length !== 1)) {
    throw new ApiError(409, "TICKET_CLOSED", "Reopen the ticket before making changes.");
  }
  if (patch.status === "closed" && ticket.status !== "resolved") {
    throw new ApiError(409, "INVALID_TRANSITION", "Resolve the ticket before closing it.");
  }
  if ((ticket.requesterId || ticket.chatId) && patch.requesterEmail && patch.requesterEmail !== ticket.requesterEmail) {
    throw new ApiError(409, "REQUESTER_LINKED", "This ticket is linked to a customer account.");
  }
  if (patch.assigneeId) await checkAssignee(ctx, new Types.ObjectId(patch.assigneeId));
  const changes: Record<string, unknown> = { ...patch };
  if (patch.priority) changes.prioritySource = "manual";
  if (input === "classify" || patch.subject !== undefined || patch.description !== undefined) {
    const classification = classifyTicket({
      subject: patch.subject ?? ticket.subject, description: patch.description ?? ticket.description,
    });
    changes.classification = classification;
    if (!patch.priority && ticket.prioritySource === "model") changes.priority = classification.suggestedPriority;
  }
  if (patch.status && patch.status !== ticket.status) {
    if (["resolved", "closed"].includes(ticket.status) && !["resolved", "closed"].includes(patch.status)) {
      changes.sla = startSla(ctx.organization.slaPolicy, patch.priority ?? ticket.priority);
    }
    changes.closedAt = patch.status === "closed" ? new Date() : null;
    if (patch.status !== "closed") {
      changes.resolvedAt = patch.status === "resolved" ? new Date() : null;
      changes.resolvedBy = patch.status === "resolved" ? ctx.actorId : null;
    }
  }
  // Include the version read during authorization so racing claims cannot overwrite one another.
  let updated = await Ticket.findOneAndUpdate(
    { ...scope(ctx), _id: ticket._id, __v: ticket.__v },
    { $set: changes, $inc: { __v: 1 } },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) throw new ApiError(409, "TICKET_CHANGED", "The ticket changed. Reload it and try again.");
  if (changes.sla) updated = await automate(updated, "reopened");
  ticketChanged(updated, updated.status !== ticket.status || updated.subject !== ticket.subject ||
    updated.description !== ticket.description);
  if (updated.assigneeId && !updated.assigneeId.equals(ticket.assigneeId)) await notify(updated, ctx.actorId, "assigned");
  if (updated.status !== ticket.status) await notify(updated, ctx.actorId, "status");
  return view(updated);
}
