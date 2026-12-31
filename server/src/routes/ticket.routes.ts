import { suggestReply, suggestionOptions } from "../services/reply-suggestion.service.js";
import { staffConversations } from "./conversation.routes.js";
import { z } from "zod";
import { Router } from "express";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { createTicket, getTicket, listCustomers, listTickets, queueCounts, updateTicket } from "../services/ticket.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { staffTicket, ticketId, ticketPatch, ticketQuery } from "../validators/ticket.validator.js";

export const ticketRouter = Router();
ticketRouter.use(requireOrganizationPermission("tickets:work"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const upload = req.method === "POST" && /^\/[a-f0-9]{24}\/(messages|notes)\/?$/i.test(req.path)
    && req.is("multipart/form-data");
  if (["POST", "PATCH"].includes(req.method) && !upload && !req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  }
  next();
});

ticketRouter.post("/", async (req, res) => {
  const ticket = await createTicket(organizationContext(req), staffTicket.parse(req.body));
  sendSuccess(res, "Ticket created.", { ticket }, 201);
});
ticketRouter.get("/", async (req, res) => {
  const data = await listTickets(organizationContext(req), ticketQuery.parse(req.query));
  sendSuccess(res, "Tickets retrieved.", data);
});
ticketRouter.get("/counts", async (req, res) => {
  sendSuccess(res, "Ticket counts retrieved.", await queueCounts(organizationContext(req)));
});
ticketRouter.get("/customers", async (req, res) => {
  const paging = ticketQuery.pick({ page: true, limit: true }).parse(req.query);
  sendSuccess(res, "Customers retrieved.", await listCustomers(organizationContext(req), paging));
});
ticketRouter.get("/:ticketId", async (req, res) => {
  const ticket = await getTicket(organizationContext(req), ticketId.parse(req.params.ticketId));
  sendSuccess(res, "Ticket retrieved.", { ticket });
});
ticketRouter.patch("/:ticketId", async (req, res) => {
  const ticket = await updateTicket(organizationContext(req), ticketId.parse(req.params.ticketId), ticketPatch.parse(req.body));
  sendSuccess(res, "Ticket updated.", { ticket });
});
ticketRouter.post("/:ticketId/classify", requireOrganizationPermission("tickets:manage"), async (req, res) => {
  z.strictObject({}).parse(req.body);
  const ticket = await updateTicket(organizationContext(req), ticketId.parse(req.params.ticketId), "classify");
  sendSuccess(res, "Ticket classified.", { ticket });
});
ticketRouter.post("/:ticketId/suggest-reply", async (req, res) => {
  const { tone } = suggestionOptions.parse(req.body);
  const suggestion = await suggestReply(organizationContext(req), ticketId.parse(req.params.ticketId), tone);
  sendSuccess(res, "Reply drafted for review.", { suggestion });
});
ticketRouter.use(staffConversations);
