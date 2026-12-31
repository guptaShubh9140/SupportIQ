import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import { authenticateToken } from "../middlewares/auth.middleware.js";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { Organization } from "../models/organization.model.js";
import { activeChatOrg, beginChat, chatActor, chatTicket, greeting, resolveChat, sendChat, snapshot } from "../services/chat.service.js";
import { download } from "../services/conversation.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { ticketId } from "../validators/ticket.validator.js";

export const chatSettings = Router();
chatSettings.use(requireOrganizationPermission("knowledge:manage"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (organizationContext(req).organization.archivedAt) throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Workspace unavailable.");
  next();
});
chatSettings.get("/", (req, res) => {
  const { organization } = organizationContext(req);
  sendSuccess(res, "Chat configuration.", organization.chat ?? { enabled: false, greeting });
});
chatSettings.put("/", async (req, res) => {
  const { organization } = organizationContext(req);
  const settings = z.strictObject({ enabled: z.boolean(), greeting: z.string().trim().min(1).max(180) }).parse(req.body);
  const result = await Organization.updateOne({ _id: organization._id, archivedAt: null }, { $set: { chat: settings } });
  if (!result.matchedCount) throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Workspace unavailable.");
  sendSuccess(res, "Chat configuration saved.", settings);
});

export const chatRouter = Router({ mergeParams: true });
const limit = (max: number) => rateLimit({
  windowMs: 60000, limit: max, standardHeaders: "draft-8", legacyHeaders: false,
  handler: (_req, _res, next) => next(new ApiError(429, "RATE_LIMIT_EXCEEDED", "Please wait a minute.")),
});
chatRouter.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method === "POST" && !req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  next();
});
async function context(req: Request) {
  const org = await activeChatOrg(ticketId.parse(req.params.organizationId));
  const auth = req.get("Authorization");
  const user = auth ? await authenticateToken(auth.match(/^Bearer ([^ ]+)$/)?.[1] ?? "") : undefined;
  return { org, user };
}
async function session(req: Request) {
  const { org, user } = await context(req);
  const chat = await resolveChat(org, req.get("X-Chat-Token"), user);
  return { org, user, chat };
}
chatRouter.get("/", async (req, res) => {
  const { org } = await context(req);
  sendSuccess(res, "Chat available.", { name: org.name, greeting: org.chat!.greeting, cloud: env.KNOWLEDGE_PROVIDER === "openai" });
});
chatRouter.post("/sessions", limit(8), async (req, res) => {
  z.strictObject({}).parse(req.body);
  const { org, user } = await context(req);
  sendSuccess(res, "Chat started.", await beginChat(org, user), 201);
});
chatRouter.get("/messages", async (req, res) => {
  const { org, user, chat } = await session(req);
  sendSuccess(res, "Chat retrieved.", await snapshot(chat, org, user));
});
chatRouter.post("/messages", limit(20), async (req, res) => {
  const input = z.strictObject({
    requestId: z.uuid(), question: z.string().trim().min(1).max(800), human: z.boolean().default(false),
  }).parse(req.body);
  const { org, user, chat } = await session(req);
  sendSuccess(res, "Chat updated.", await sendChat(chat, org, input, user));
});
chatRouter.get("/messages/:messageId/attachments/:fileId", async (req, res) => {
  const { org, user, chat } = await session(req);
  const ticket = await chatTicket(chat, org, user);
  if (!ticket) throw new ApiError(404, "ATTACHMENT_NOT_FOUND", "Attachment not found.");
  const file = await download(chatActor(chat), ticket.id, ticketId.parse(req.params.messageId), ticketId.parse(req.params.fileId));
  res.attachment(file.name).type(file.mime).send(file.bytes);
});
