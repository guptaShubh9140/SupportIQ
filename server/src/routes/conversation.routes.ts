import { automate } from "../services/workflow.service.js";
import { saveFeedback } from "../services/feedback.service.js";
import { feedbackInput } from "../validators/feedback.validator.js";
import { attachmentBody, parseAttachments } from "../middlewares/attachments.js";
import { startSla } from "../config/sla.js";
import { initialClassification } from "../services/ticket.service.js";
import { notify, ticketChanged } from "../services/notification.service.js";
import { Router, type Request } from "express";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { organizationActor, organizationContext } from "../middlewares/organization.middleware.js";
import { Organization } from "../models/organization.model.js";
import { Ticket } from "../models/ticket.model.js";
import { download, history, messageBody, pagination, postMessage } from "../services/conversation.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { organizationIdSchema } from "../validators/organization.validator.js";
import { newTicket, ticketId } from "../validators/ticket.validator.js";

function customer(req: Request) {
  return { organizationId: organizationIdSchema.parse(req.params.organizationId), requesterId: organizationActor(req) };
}

type ResolveActor = typeof customer | typeof organizationContext;

function submit(actor: ResolveActor, kind: "reply" | "note") {
  return async (req: Request, res: import("express").Response) => {
    const id = ticketId.parse(req.params.ticketId);
    const input = req.is("multipart/form-data")
      ? await parseAttachments(req) : { ...messageBody.parse(req.body), files: [] };
    const message = await postMessage(actor(req), id, kind, input.body, input.files);
    sendSuccess(res, kind === "reply" ? "Reply added." : "Internal note added.", { message }, 201);
  };
}

function conversations(actor: ResolveActor) {
  const router = Router({ mergeParams: true });
  router.get("/:ticketId/messages", async (req, res) => {
    const data = await history(actor(req), ticketId.parse(req.params.ticketId), pagination.parse(req.query));
    sendSuccess(res, "Conversation retrieved.", data);
  });
  router.post("/:ticketId/messages", attachmentBody, submit(actor, "reply"));
  router.get("/:ticketId/messages/:messageId/attachments/:attachmentId", async (req, res) => {
    const { ticketId: id, messageId, attachmentId } = req.params;
    const file = await download(actor(req), ticketId.parse(id), ticketId.parse(messageId), ticketId.parse(attachmentId));
    res.attachment(file.name).type(file.mime).send(file.bytes);
  });
  return router;
}

export const staffConversations = conversations(organizationContext);
staffConversations.post("/:ticketId/notes", attachmentBody, submit(organizationContext, "note"));

export const customerTickets = Router({ mergeParams: true });
customerTickets.use(requireAuth, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const upload = /^\/[a-f0-9]{24}\/messages\/?$/i.test(req.path) && req.is("multipart/form-data");
  if (req.method === "POST" && !upload && !req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  }
  const org = await Organization.findOne({ _id: customer(req).organizationId, archivedAt: null }).select("slaPolicy");
  if (!org) {
    throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
  }
  res.locals.slaPolicy = org.slaPolicy;
  next();
});

const submission = newTicket.pick({ subject: true, description: true });
function summary(ticket: InstanceType<typeof Ticket>) {
  const { _id, subject, description, status, createdAt } = ticket;
  return { id: _id, subject, description, status, createdAt };
}

customerTickets.post("/", async (req, res) => {
  const scope = customer(req);
  const input = submission.parse(req.body);
  const initial = initialClassification(input);
  const ticket = await automate(await Ticket.create({
    ...input, ...initial, sla: startSla(res.locals.slaPolicy, initial.priority), ...scope, createdBy: scope.requesterId, requesterEmail: req.authUser!.email,
  }), "created");
  ticketChanged(ticket, true);
  await notify(ticket, scope.requesterId, "created");
  sendSuccess(res, "Ticket created.", { ticket: summary(ticket) }, 201);
});
customerTickets.get("/", async (req, res) => {
  const scope = customer(req);
  const { page, limit } = pagination.parse(req.query);
  const [tickets, total] = await Promise.all([
    Ticket.find(scope).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    Ticket.countDocuments(scope),
  ]);
  sendSuccess(res, "Tickets retrieved.", {
    tickets: tickets.map(summary), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});
customerTickets.post("/:ticketId/feedback", async (req, res) => {
  const feedback = await saveFeedback(customer(req), ticketId.parse(req.params.ticketId), feedbackInput.parse(req.body));
  sendSuccess(res, "Thank you for your feedback.", { feedback }, 201);
});
customerTickets.get("/:ticketId", async (req, res) => {
  const scope = customer(req);
  const ticket = await Ticket.findOne({ _id: ticketId.parse(req.params.ticketId), ...scope }).select("+feedback");
  if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");
  const f = ticket.feedback;
  const canRate = !f && ["resolved", "closed"].includes(ticket.status) && !ticket.resolvedBy?.equals(scope.requesterId);
  sendSuccess(res, "Ticket retrieved.", { ticket: { ...summary(ticket), ...(canRate && { canRate }),
    ...(f && { feedback: { rating: f.rating, comment: f.comment, submittedAt: f.submittedAt } }) } });
});
customerTickets.use(conversations(customer));
