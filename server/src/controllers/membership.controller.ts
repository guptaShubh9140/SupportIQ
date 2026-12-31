import type { Request, RequestHandler, Response } from "express";
import { organizationContext } from "../middlewares/organization.middleware.js";
import { acceptInvitation, changeMemberRole, inviteMember, listInvitations, listMembers, removeMember, revokeInvitation } from "../services/membership.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { acceptInvitationSchema, changeMemberRoleSchema, inviteSchema, teamListSchema } from "../validators/membership.validator.js";
import { organizationIdSchema } from "../validators/organization.validator.js";

function jsonRequired(req: Request) {
  if (!req.is("application/json")) throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request as application/json.");
}

function respond<T>(res: Response, message: string, data?: T, status = 200) {
  res.set("Cache-Control", "no-store");
  sendSuccess(res, message, data, status);
}

export const invite: RequestHandler = async (req, res) => {
  jsonRequired(req);
  const data = await inviteMember(organizationContext(req), inviteSchema.parse(req.body));
  respond(res, "Invitation created.", data, 201);
};

export const accept: RequestHandler = async (req, res) => {
  jsonRequired(req);
  if (!req.authUser?.isActive) throw new ApiError(401, "AUTH_REQUIRED", "Authentication is required.");
  respond(res, "Invitation accepted.", await acceptInvitation(req.authUser, acceptInvitationSchema.parse(req.body).token));
};

export const members: RequestHandler = async (req, res) => {
  respond(res, "Members retrieved.", await listMembers(organizationContext(req), teamListSchema.parse(req.query)));
};

export const invitations: RequestHandler = async (req, res) => {
  respond(res, "Invitations retrieved.", await listInvitations(organizationContext(req), teamListSchema.parse(req.query)));
};

export const revoke: RequestHandler = async (req, res) => {
  const invitation = await revokeInvitation(organizationContext(req), organizationIdSchema.parse(req.params.invitationId));
  respond(res, "Invitation revoked.", { invitation });
};

export const changeRole: RequestHandler = async (req, res) => {
  jsonRequired(req);
  const membership = await changeMemberRole(organizationContext(req), organizationIdSchema.parse(req.params.memberId), changeMemberRoleSchema.parse(req.body).role);
  respond(res, "Member role updated.", { membership });
};

export const remove: RequestHandler = async (req, res) => {
  await removeMember(organizationContext(req), organizationIdSchema.parse(req.params.memberId));
  respond(res, "Member removed.");
};
