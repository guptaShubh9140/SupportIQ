import { automate } from "./workflow.service.js";
import { createHash, randomBytes } from "node:crypto";
import { startSla } from "../config/sla.js";
import { SupportChat, type Chat } from "../models/chat.model.js";
import { Organization, type OrganizationDocument } from "../models/organization.model.js";
import { Ticket } from "../models/ticket.model.js";
import { TicketMessage } from "../models/ticket-message.model.js";
import type { UserDocument } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { history, postMessage } from "./conversation.service.js";
import { consume } from "./entitlements.js";
import { askKnowledge } from "./knowledge.service.js";
import { notify, ticketChanged } from "./notification.service.js";
import { initialClassification } from "./ticket.service.js";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const expired = () => new ApiError(401, "CHAT_EXPIRED", "Start a new chat.");
export const greeting = "Hi! How can we help you today?";

export async function activeChatOrg(id: string) {
  const org = await Organization.findOne({ _id: id, archivedAt: null, "chat.enabled": true });
  if (!org) throw new ApiError(404, "CHAT_DISABLED", "Support chat is unavailable.");
  return org;
}

export async function beginChat(org: OrganizationDocument, user?: UserDocument) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 3600000);
  await SupportChat.create({ organizationId: org._id, tokenHash: digest(token), expiresAt, requesterId: user?._id });
  return { token, expiresAt };
}

export async function resolveChat(org: OrganizationDocument, token?: string, user?: UserDocument) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw expired();
  const chat = await SupportChat.findOne({
    organizationId: org._id, tokenHash: digest(token), expiresAt: { $gt: new Date() },
    requesterId: user ? user._id : { $exists: false },
  });
  if (!chat) throw expired();
  return chat;
}

export function chatActor(chat: Chat) {
  const organizationId = chat.organizationId.toString();
  return chat.requesterId ? { organizationId, requesterId: chat.requesterId } : { organizationId, chatId: chat._id };
}

function transcript(chat: Chat) {
  const question = chat.turns.at(-1)!.question;
  const earlier = chat.turns.slice(0, -1).map(turn =>
    "Customer: " + turn.question + "\nAssistant: " + turn.answer).join("\n\n");
  return question + (earlier ? "\n\nEarlier chat\n" + earlier.slice(-8900) : "");
}

const duplicate = (error: unknown) => (error as { code?: number })?.code === 11000;

// Persist the decision before creating a ticket. If a request is interrupted, a
// later read repairs the missing ticket. A unique chatId serializes creation.
export async function chatTicket(chat: Chat, org: OrganizationDocument, user?: UserDocument) {
  if (!chat.handoff) return null;
  const scope = { organizationId: org._id, chatId: chat._id };
  const previous = await Ticket.findOne(scope);
  if (previous) return previous;
  const question = chat.turns.at(-1)!.question;
  const subject = question.replace(/\s+/g, " ").slice(0, 155);
  const initial = initialClassification({ subject, description: question });
  const actor = user?._id ?? chat._id;
  try {
    const ticket = await automate(await Ticket.create({
      ...scope, ...initial, subject, description: transcript(chat), createdBy: actor,
      requesterId: user?._id, requesterEmail: user?.email, sla: startSla(org.slaPolicy, initial.priority),
    }), "created");
    ticketChanged(ticket, !!user);
    await notify(ticket, actor, "created");
    return ticket;
  } catch (error) {
    if (!duplicate(error)) throw error;
    return Ticket.findOne(scope).orFail();
  }
}

export async function snapshot(chat: Chat, org: OrganizationDocument, user?: UserDocument) {
  const turns = chat.turns.map(({ question, answer, sources }) => ({ question, answer, sources }));
  const ticket = await chatTicket(chat, org, user);
  if (!ticket) return { turns, messages: [] };
  const data = await history(chatActor(chat), ticket.id, { page: 1, limit: 100 });
  return { turns, ticket: { id: ticket.id, status: ticket.status, linked: !!user },
    messages: data.messages.reverse(), truncated: data.pagination.total > 100 };
}

export async function sendChat(chat: Chat, org: OrganizationDocument, input: {
  requestId: string; question: string; human: boolean;
}, user?: UserDocument) {
  const { requestId, question, human } = input;
  if (chat.turns.some(turn => turn.requestId === requestId)) return snapshot(chat, org, user);
  const ticket = await chatTicket(chat, org, user);
  if (ticket) {
    const existing = { ticketId: ticket._id, chatRequest: requestId };
    if (!await TicketMessage.exists(existing)) {
      try { await postMessage(chatActor(chat), ticket.id, "reply", question, [], requestId); }
      catch (error) {
        if (!duplicate(error) || !await TicketMessage.exists(existing)) throw error;
      }
    }
    return snapshot(chat, org, user);
  }
  const wantsStaff = human || /^(?:(?:please )?(?:can i |i want to |i need to )?(?:talk|speak|chat|connect)(?: me)? (?:to|with) (?:a |an )?)?(?:human|agent|real person|support agent)(?: please)?[.!?]*$/i.test(question);
  const result = wantsStaff || !await consume(org._id, "chat") ? null :
    await askKnowledge(org._id, question, "friendly", true);
  await activeChatOrg(org.id);
  const handoff = !result?.answer;
  const answer = result?.answer || (wantsStaff ? "I've sent your request to the support team." :
    "I couldn't resolve this here, so I've opened a ticket for the support team.");
  const sources = result?.source === "openai" ? result.sources : result?.sources.slice(0, 1) ?? [];
  const saved = await SupportChat.findOneAndUpdate({
    _id: chat._id, organizationId: org._id, __v: chat.__v, handoff: false, expiresAt: { $gt: new Date() },
  }, {
    $inc: { __v: 1 }, $set: { handoff },
    // Bound the chat document without escalating an otherwise answerable question.
    $push: { turns: { $each: [{ requestId, question, answer, sources: [...new Set(sources.map(s => s.title))] }], $slice: -20 } },
  }, { returnDocument: "after" });
  if (saved) return snapshot(saved, org, user);
  const latest = await SupportChat.findById(chat._id);
  if (latest?.turns.some(t => t.requestId === requestId)) return snapshot(latest, org, user);
  throw new ApiError(409, "CHAT_CHANGED", "The conversation changed. Please retry.");
}
