import { automate } from "./workflow.service.js";
import { discardFiles, readFile, storeFiles } from "./attachment.service.js";
import type { Upload } from "../middlewares/attachments.js";
import { notify, ticketChanged } from "../services/notification.service.js";
import { z } from "zod";
import { EventEmitter } from "node:events";
import { hasOrganizationPermission } from "../config/organization-permissions.js";
import type { OrganizationContext } from "../middlewares/organization.middleware.js";
import { TicketMessage } from "../models/ticket-message.model.js";
import { Ticket } from "../models/ticket.model.js";
import { ApiError } from "../utils/api-error.js";
import { ticketQuery } from "../validators/ticket.validator.js";
import { findTicket } from "./ticket.service.js";
import type { Types } from "mongoose";

export const messageBody = z.strictObject({ body: z.string().trim().min(1).max(5000) });
export const pagination = ticketQuery.pick({ page: true, limit: true });
type Page = z.infer<typeof pagination>;
type Customer = { organizationId: string; requesterId: Types.ObjectId };
type Visitor = { organizationId: string; chatId: Types.ObjectId };
type Actor = OrganizationContext | Customer | Visitor;

export async function accessibleTicket(actor: Actor, id: string) {
  if ("role" in actor) return findTicket(actor, id);
  const ticket = await Ticket.findOne({ _id: id, ...actor });
  if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");
  return ticket;
}

type Message = InstanceType<typeof TicketMessage>;
export const conversationEvents = new EventEmitter<{ saved: [Message] }>();
export function view(message: Message, staff: boolean) {
  const { _id, sender, kind, body, createdAt, authorId } = message;
  const attachments = message.attachments?.map(({ fileId: id, name, mime, size }) => ({ id, name, mime, size }));
  return { id: _id, sender, kind, body, createdAt, ...(staff && { authorId }),
    ...(attachments?.length && { attachments }) };
}

export async function download(actor: Actor, id: string, messageId: string, fileId: string) {
  const ticket = await accessibleTicket(actor, id);
  const message = await TicketMessage.findOne({
    _id: messageId, organizationId: ticket.organizationId, ticketId: ticket._id,
    "attachments.fileId": fileId, ...(!("role" in actor) && { kind: "reply" as const }),
  }).select("+attachments.content");
  const file = message?.attachments?.find(item => item.fileId === fileId);
  if (!file) throw new ApiError(404, "ATTACHMENT_NOT_FOUND", "Attachment not found.");
  return { name: file.name, mime: file.mime, bytes: await readFile(file) };
}

export async function history(actor: Actor, id: string, { page, limit }: Page) {
  const ticket = await accessibleTicket(actor, id);
  const staff = "role" in actor;
  const filter = {
    organizationId: ticket.organizationId, ticketId: ticket._id,
    ...(!staff && { kind: "reply" as const }),
  };
  const [messages, total] = await Promise.all([
    TicketMessage.find(filter).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    TicketMessage.countDocuments(filter),
  ]);
  return {
    messages: messages.map(message => view(message, staff)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export function requireStaffReply(actor: OrganizationContext, ticket: InstanceType<typeof Ticket>) {
  if (!hasOrganizationPermission(actor.role, "tickets:manage")
      && !ticket.assigneeId?.equals(actor.actorId)) {
    throw new ApiError(403, "FORBIDDEN", "Claim this ticket before replying.");
  }
  requireOpen(ticket);
}

function requireOpen(ticket: InstanceType<typeof Ticket>) {
  if (ticket.status === "closed") {
    throw new ApiError(409, "TICKET_CLOSED", "Reopen the ticket before posting.");
  }
}

async function writableTicket(actor: Actor, id: string, kind: "reply" | "note") {
  const ticket = await accessibleTicket(actor, id);
  const staff = "role" in actor;
  if (!staff && kind === "note") throw new ApiError(403, "FORBIDDEN", "Staff only.");
  if (staff && kind === "reply") requireStaffReply(actor, ticket);
  else requireOpen(ticket);
  return ticket;
}

export async function postMessage(actor: Actor, id: string, kind: "reply" | "note", body: string, files: Upload[] = [], chatRequest?: string) {
  let ticket = await writableTicket(actor, id, kind);
  const staff = "role" in actor;
  const attachments = await storeFiles(files);
  let message: Message;
  try {
    // An upload can outlast a reassignment or ticket closure.
    if (attachments.some(file => file.key)) ticket = await writableTicket(actor, id, kind);
    message = await TicketMessage.create({
      organizationId: ticket.organizationId, ticketId: ticket._id, kind, body,
      ...(attachments.length && { attachments }),
      authorId: staff ? actor.actorId : "chatId" in actor ? actor.chatId : actor.requesterId,
      ...("chatId" in actor && { guest: true }),
      ...(chatRequest && { chatRequest }),
      sender: staff ? "staff" : "customer",
    });
  } catch (error) {
    await discardFiles(attachments);
    throw error;
  }
  if (staff && kind === "reply" && ticket.sla && !ticket.sla.firstReplyAt) {
    // The saved message is authoritative. The scanner repairs a missed write before alerting.
    try {
      const updated = await Ticket.findOneAndUpdate({
        _id: ticket._id, "sla.cycle": ticket.sla.cycle,
        $or: [{ "sla.firstReplyAt": null }, { "sla.firstReplyAt": { $gt: message.createdAt } }],
      }, { $set: { "sla.firstReplyAt": message.createdAt } }, { returnDocument: "after", timestamps: false });
      if (updated) ticketChanged(updated, false);
    } catch {
      console.error("Could not record first reply time", ticket._id.toString());
    }
  }
  if (!staff && kind === "reply") ticket = await automate(ticket, "customer_reply", body);
  conversationEvents.emit("saved", message);
  if (kind === "reply") await notify(ticket, message.authorId, staff ? "staff-reply" : "customer-reply");
  return view(message, staff);
}
