import { Router } from "express";
import { defaultPolicy, policySchema } from "../config/sla.js";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { Organization } from "../models/organization.model.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";

export const slaRouter = Router();
slaRouter.use(requireOrganizationPermission("tickets:work"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (organizationContext(req).organization.archivedAt) {
    throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this workspace first.");
  }
  next();
});
slaRouter.get("/", (req, res) => {
  const policy = organizationContext(req).organization.slaPolicy ?? defaultPolicy;
  sendSuccess(res, "SLA policy retrieved.", { policy });
});
slaRouter.put("/", requireOrganizationPermission("tickets:manage"), async (req, res) => {
  const policy = policySchema.parse(req.body);
  const { organization } = organizationContext(req);
  const result = await Organization.updateOne({ _id: organization._id, archivedAt: null }, { $set: { slaPolicy: policy } });
  if (!result.matchedCount) throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Workspace unavailable.");
  sendSuccess(res, "SLA policy saved.", { policy });
});
