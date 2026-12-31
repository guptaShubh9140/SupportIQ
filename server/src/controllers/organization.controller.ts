import type { RequestHandler } from "express";
import { organizationActor, organizationContext, ownedOrganizationContext } from "../middlewares/organization.middleware.js";
import { createOrganization, listOrganizations, publicOrganization, setOrganizationArchived, updateOrganization } from "../services/organization.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { createOrganizationSchema, organizationListSchema, updateOrganizationSchema } from "../validators/organization.validator.js";

export const create: RequestHandler = async (req, res) => {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  const organization = await createOrganization(organizationActor(req), createOrganizationSchema.parse(req.body));
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Organization created.", { organization }, 201);
};

export const list: RequestHandler = async (req, res) => {
  const data = await listOrganizations(organizationActor(req), organizationListSchema.parse(req.query));
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Organizations retrieved.", data);
};

export const get: RequestHandler = (req, res) => {
  const { organization, role } = organizationContext(req);
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Organization retrieved.", { organization: publicOrganization(organization, role) });
};

export const update: RequestHandler = async (req, res) => {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
  const { ownerId, organization } = ownedOrganizationContext(req);
  const updated = await updateOrganization(ownerId, organization._id, updateOrganizationSchema.parse(req.body));
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "Organization updated.", { organization: updated });
};

function archiveHandler(archived: boolean): RequestHandler {
  return async (req, res) => {
    const { ownerId, organization } = ownedOrganizationContext(req);
    const updated = await setOrganizationArchived(ownerId, organization._id, archived);
    res.set("Cache-Control", "no-store");
    sendSuccess(res, archived ? "Organization archived." : "Organization restored.", { organization: updated });
  };
}

export const archive = archiveHandler(true);
export const restore = archiveHandler(false);
