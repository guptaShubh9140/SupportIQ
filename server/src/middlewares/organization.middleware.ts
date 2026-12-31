import type { Request, RequestHandler } from "express";
import { Organization, type OrganizationDocument } from "../models/organization.model.js";
import { MEMBER_ROLES, OrganizationMembership, type OrganizationRole } from "../models/organization-membership.model.js";
import { hasOrganizationPermission, type OrganizationPermission } from "../config/organization-permissions.js";
import { requireDatabase } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import { organizationIdSchema } from "../validators/organization.validator.js";

declare global {
  namespace Express {
    interface Request {
      organization?: OrganizationDocument;
      organizationRole?: OrganizationRole;
    }
  }
}

export function organizationActor(req: Request) {
  if (!req.authUser?.isActive) throw new ApiError(401, "AUTH_REQUIRED", "Authentication is required.");
  return req.authUser._id;
}

export function ownedOrganizationContext(req: Request) {
  const ownerId = organizationActor(req);
  if (!req.organization || !req.organization.ownerId.equals(ownerId)) {
    throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
  }
  return { ownerId, organization: req.organization };
}

// Resolve live membership from the database. Platform admins do not bypass tenant isolation.
export const requireOrganizationAccess: RequestHandler = async (req, _res, next) => {
  const actorId = organizationActor(req);
  const id = organizationIdSchema.parse(req.params.organizationId);
  const context = await resolveMembership(actorId, id);
  req.organization = context.organization;
  req.organizationRole = context.role;
  next();
};

export async function resolveMembership(actorId: OrganizationContext["actorId"], id: string): Promise<OrganizationContext> {
  requireDatabase();
  const organization = await Organization.findById(id);
  if (organization?.ownerId.equals(actorId)) {
    return { actorId, organization, role: "owner" };
  }
  if (organization && organization.archivedAt === null) {
    const member = await OrganizationMembership.findOne({
      organizationId: organization._id, userId: actorId, status: "active", role: { $in: MEMBER_ROLES },
    });
    if (member) {
      return { actorId, organization, role: member.role };
    }
  }
  throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
}

export function organizationContext(req: Request) {
  const actorId = organizationActor(req);
  if (!req.organization || !req.organizationRole || !hasOrganizationPermission(req.organizationRole, "organization:read")) {
    throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
  }
  return { actorId, organization: req.organization, role: req.organizationRole };
}

export type OrganizationContext = ReturnType<typeof organizationContext>;

export function requireOrganizationPermission(permission: OrganizationPermission): RequestHandler {
  return (req, _res, next) => {
    const { role } = organizationContext(req);
    if (!hasOrganizationPermission(role, permission)) {
      next(new ApiError(403, "FORBIDDEN", "You do not have permission to access this resource."));
      return;
    }
    next();
  };
}
