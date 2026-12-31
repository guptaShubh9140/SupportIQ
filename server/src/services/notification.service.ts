import { reportCache } from "./report-cache.js";
import { queueEmails } from "./email-queue.js";
import { EventEmitter } from "node:events";
import { Types } from "mongoose";
import { z } from "zod";
import { hasOrganizationPermission } from "../config/organization-permissions.js";
import { hasPlatformPermission } from "../config/permissions.js";
import { resolveMembership } from "../middlewares/organization.middleware.js";
import { Notification } from "../models/notification.model.js";
import { OrganizationMembership } from "../models/organization-membership.model.js";
import { Organization } from "../models/organization.model.js";
import type { Ticket } from "../models/ticket.model.js";
import type { UserDocument } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { ticketId } from "../validators/ticket.validator.js";

export const inboxParams = z.strictObject({
  organizationId: ticketId.toLowerCase(),
  audience: z.enum(["staff", "customer"]),
});
type Params = z.infer<typeof inboxParams>;
type Inbox = Params & { recipientId: string };
type Item = InstanceType<typeof Notification>;
export type Change = { inbox: Inbox; action: "new" | "read" | "read-all"; notification?: ReturnType<typeof summary> };
export type TicketChange = { organizationId: string; ticketId: string; requesterId?: string };
export const inboxEvents = new EventEmitter<{ change: [Change]; ticket: [TicketChange] }>();

// Shared views also change on edits that do not generate a personal notification.
export function ticketChanged(ticket: Pick<InstanceType<typeof Ticket>, "_id" | "organizationId" | "requesterId">, customerVisible: boolean) {
  void reportCache.invalidate(ticket.organizationId.toString());
  inboxEvents.emit("ticket", {
    organizationId: ticket.organizationId.toString(),
    ticketId: ticket._id.toString(),
    requesterId: customerVisible ? ticket.requesterId?.toString() : undefined,
  });
}

export async function authorizeInbox(user: UserDocument, { organizationId, audience }: Params): Promise<Inbox> {
  const inbox = { organizationId, audience, recipientId: user._id.toString() };
  if (audience === "staff" && hasPlatformPermission(user.platformRole, "organizations:manage")) {
    const ctx = await resolveMembership(user._id, organizationId);
    if (!ctx.organization.archivedAt && hasOrganizationPermission(ctx.role, "tickets:work")) return inbox;
  }
  if (audience === "customer" && await Organization.exists({ _id: organizationId, archivedAt: null })) return inbox;
  throw new ApiError(404, "INBOX_NOT_FOUND", "Inbox not found.");
}

function summary(item: Item) {
  const { _id, ticketId, kind, status, createdAt, readAt } = item;
  return { id: _id, ticketId, kind, status, createdAt, readAt };
}

type Event = "created" | "assigned" | "customer-reply" | "staff-reply" | "status";
export async function notify(ticket: InstanceType<typeof Ticket>, actor: Types.ObjectId, event: Event) {
  try {
    const { organizationId, requesterId, assigneeId } = ticket;
    const recipients = new Map<string, Inbox>();
    function add(id: Types.ObjectId | null | undefined, audience: Inbox["audience"]) {
      if (!id || actor.equals(id)) return;
      const recipientId = id.toString();
      recipients.set(audience + recipientId, { organizationId: organizationId.toString(), recipientId, audience });
    }
    if (event === "created" || (event === "customer-reply" && !assigneeId)) {
      const org = await Organization.findById(organizationId).select("ownerId");
      add(org?.ownerId, "staff");
      const members = await OrganizationMembership.find({
        organizationId, status: "active", role: { $in: ["agent", "admin"] },
      }).select("userId");
      for (const member of members) add(member.userId, "staff");
    } else {
      if (event !== "staff-reply") add(assigneeId, "staff");
      if (event === "staff-reply" || event === "status") add(requesterId, "customer");
    }
    if (!recipients.size) {
      if (event === "created") await queueEmails([], ticket);
      return;
    }
    const kind: Item["kind"] = event === "staff-reply" || event === "customer-reply" ? "reply" : event;
    const items = await Notification.insertMany(Array.from(recipients.values(), inbox => ({
      audience: inbox.audience, organizationId, recipientId: new Types.ObjectId(inbox.recipientId), ticketId: ticket._id, kind,
      status: event === "status" ? ticket.status : undefined,
    })));
    for (const item of items) {
      const inbox = recipients.get(item.audience + item.recipientId.toString())!;
      inboxEvents.emit("change", { inbox, action: "new", notification: summary(item) });
    }
    await queueEmails(items, event === "created" ? ticket : undefined);
  } catch {
    // The ticket/message is already durable. Retrying its HTTP request could duplicate it.
    console.error("Could not record ticket notification", ticket._id.toString(), event);
  }
}

// An outbox retry can repeat this call after only some recipients were saved.
export async function notifyEscalation(ticket: Pick<InstanceType<typeof Ticket>, "_id" | "organizationId" | "assigneeId" | "sla">, milestone: "reply" | "resolution") {
  const { organizationId, assigneeId, sla } = ticket;
  const org = await Organization.findOne({ _id: organizationId, archivedAt: null }).select("ownerId");
  if (!org || !sla) return false;
  const members = await OrganizationMembership.find({
    organizationId, status: "active", $or: [{ role: "admin" }, { userId: assigneeId, role: "agent" }],
  }).select("userId");
  const recipients = new Set([org.ownerId.toString(), ...members.flatMap(m => m.userId ? [m.userId.toString()] : [])]);
  const slaKey = sla.cycle.toString() + "-" + milestone;
  for (const recipientId of recipients) {
    const inbox: Inbox = { organizationId: organizationId.toString(), audience: "staff", recipientId };
    const saved = await Notification.findOneAndUpdate({ recipientId, slaKey }, {
      $setOnInsert: { organizationId, audience: "staff", ticketId: ticket._id,
        kind: milestone === "reply" ? "sla_reply" : "sla_resolution", createdAt: new Date(), updatedAt: new Date() },
    }, { upsert: true, returnDocument: "after", includeResultMetadata: true, timestamps: false });
    if (saved.lastErrorObject?.upserted && saved.value) {
      inboxEvents.emit("change", { inbox, action: "new", notification: summary(saved.value) });
    }
    // If an earlier scan saved the bell alert but failed to queue mail, retry the same ID.
    if (saved.value) await queueEmails([saved.value]);
  }
  return true;
}

export async function notifyFollowUp(_id: Types.ObjectId, organizationId: Types.ObjectId, ticketId: Types.ObjectId, recipientId: Types.ObjectId) {
  const saved = await Notification.findOneAndUpdate({ _id }, {
    $setOnInsert: { organizationId, recipientId, ticketId, audience: "staff", kind: "follow_up",
      createdAt: new Date(), updatedAt: new Date() },
  }, { upsert: true, returnDocument: "after", includeResultMetadata: true, timestamps: false });
  if (saved.lastErrorObject?.upserted && saved.value) {
    const inbox: Inbox = { audience: "staff", organizationId: organizationId.toString(), recipientId: recipientId.toString() };
    inboxEvents.emit("change", { inbox, action: "new", notification: summary(saved.value) });
  }
}

export function unreadCount(inbox: Inbox) {
  return Notification.countDocuments({ ...inbox, readAt: null });
}

export async function listInbox(inbox: Inbox, page: number, limit: number) {
  const [items, total, unread] = await Promise.all([
    Notification.find(inbox).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    Notification.countDocuments(inbox), unreadCount(inbox),
  ]);
  return { notifications: items.map(summary), unreadCount: unread,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function markRead(inbox: Inbox, id?: string) {
  if (!id) {
    const result = await Notification.updateMany({ ...inbox, readAt: null }, { $set: { readAt: new Date() } });
    if (result.modifiedCount) inboxEvents.emit("change", { inbox, action: "read-all" });
    return { modifiedCount: result.modifiedCount, unreadCount: await unreadCount(inbox) };
  }
  const filter = { ...inbox, _id: id };
  const changed = await Notification.findOneAndUpdate({ ...filter, readAt: null },
    { $set: { readAt: new Date() } }, { returnDocument: "after" });
  const item = changed ?? await Notification.findOne(filter);
  if (!item) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
  const notification = summary(item);
  if (changed) inboxEvents.emit("change", { inbox, action: "read", notification });
  return { notification, unreadCount: await unreadCount(inbox) };
}
