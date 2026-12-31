import { databaseReady } from "../config/database.js";
import { ApiError } from "../utils/api-error.js";
import { organizationIdSchema as id } from "../validators/organization.validator.js";
import { activityQuery, auditQuery, workspaceQuery, subscriptionsQuery, userChange, workspaceChange } from "../validators/admin.validator.js";
import { platformSummary, events, subscriptions, workspaces, setUserAccess, setWorkspaceAccess } from "../services/platform.service.js";
import { httpMetrics } from "../middlewares/http.middleware.js";
import { reportCache } from "../services/report-cache.js";
import { sendSuccess } from "../utils/api-response.js";
import { Router } from "express";
import { overview, users } from "../controllers/admin.controller.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { requirePlatformPermission } from "../middlewares/authorize.middleware.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requirePlatformPermission("platform:admin:access"));
adminRouter.get("/metrics", requirePlatformPermission("platform:overview:read"), async (_req, res) => {
  sendSuccess(res, "Service metrics.", { http: httpMetrics(), reports: reportCache.metrics(), database: await databaseReady() });
});
adminRouter.get("/overview", requirePlatformPermission("platform:overview:read"), overview);
adminRouter.get("/users", requirePlatformPermission("platform:users:read"), users);

const manage = requirePlatformPermission("platform:manage");
adminRouter.get("/analytics", manage, async (req, res) => {
  const { days } = activityQuery.parse(req.query);
  sendSuccess(res, "Platform activity.", await platformSummary(Number(days)));
});
adminRouter.get("/workspaces", manage, async (req, res) => {
  sendSuccess(res, "Workspace directory.", await workspaces(workspaceQuery.parse(req.query)));
});
adminRouter.get("/subscriptions", manage, async (req, res) => {
  sendSuccess(res, "Subscription history.", await subscriptions(subscriptionsQuery.parse(req.query)));
});
adminRouter.get("/audit", manage, async (req, res) => {
  sendSuccess(res, "Administrative changes.", await events(auditQuery.parse(req.query)));
});
adminRouter.patch("/users/:userId/status", manage, async (req, res) => {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  const { active, reason } = userChange.parse(req.body);
  await setUserAccess(req.authUser!, id.parse(req.params.userId), active, reason);
  sendSuccess(res, active ? "Account reactivated." : "Account suspended.");
});
adminRouter.patch("/workspaces/:organizationId/status", manage, async (req, res) => {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  const { archived, reason } = workspaceChange.parse(req.body);
  await setWorkspaceAccess(req.authUser!, id.parse(req.params.organizationId), archived, reason);
  sendSuccess(res, archived ? "Workspace archived." : "Workspace restored.");
});
