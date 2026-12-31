import { z } from "zod";
import { emailSettings, requestCode, setEmailPreference } from "../services/email-settings.js";
import { Router, type Request } from "express";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { authorizeInbox, inboxParams, listInbox, markRead, unreadCount } from "../services/notification.service.js";
import { sendSuccess } from "../utils/api-response.js";
import { ticketId, ticketQuery } from "../validators/ticket.validator.js";

const paging = ticketQuery.pick({ page: true, limit: true });
function inbox(req: Request) {
  const { organizationId, audience } = req.params;
  return authorizeInbox(req.authUser!, inboxParams.parse({ organizationId, audience }));
}

export const notificationRouter = Router({ mergeParams: true });
notificationRouter.use(requireAuth, (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
notificationRouter.get("/", async (req, res) => {
  const { page, limit } = paging.parse(req.query);
  sendSuccess(res, "Notifications retrieved.", await listInbox(await inbox(req), page, limit));
});
notificationRouter.get("/email", async (req, res) => {
  sendSuccess(res, "Email preferences retrieved.", await emailSettings(await inbox(req), req.authUser!));
});
notificationRouter.post("/email/code", async (req, res) => {
  await inbox(req);
  z.strictObject({}).parse(req.body);
  await requestCode(req.authUser!);
  sendSuccess(res, "Verification email requested.");
});
notificationRouter.patch("/email", async (req, res) => {
  const scope = await inbox(req);
  const { enabled, code } = z.strictObject({
    enabled: z.boolean(), code: z.string().regex(/^\d{6}$/).optional(),
  }).parse(req.body);
  sendSuccess(res, "Email preferences saved.", await setEmailPreference(scope, req.authUser!, enabled, code));
});
notificationRouter.get("/unread-count", async (req, res) => {
  sendSuccess(res, "Unread count retrieved.", { unreadCount: await unreadCount(await inbox(req)) });
});
notificationRouter.patch("/read-all", async (req, res) => {
  sendSuccess(res, "Notifications marked as read.", await markRead(await inbox(req)));
});
notificationRouter.patch("/:notificationId/read", async (req, res) => {
  const id = ticketId.parse(req.params.notificationId);
  sendSuccess(res, "Notification marked as read.", await markRead(await inbox(req), id));
});
