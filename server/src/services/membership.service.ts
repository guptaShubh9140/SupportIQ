import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { hasOrganizationPermission } from "../config/organization-permissions.js";
import type { OrganizationContext } from "../middlewares/organization.middleware.js";
import { OrganizationMembership, type MemberRole, type MembershipDocument } from "../models/organization-membership.model.js";
import { Organization } from "../models/organization.model.js";
import { User, type UserDocument } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import type { InviteInput, TeamListQuery } from "../validators/membership.validator.js";
import { requireDatabase } from "./auth.service.js";
import { publicOrganization } from "./organization.service.js";

const inviteLifetimeMs = 7 * 86_400_000;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const forbidden = () => new ApiError(403, "FORBIDDEN", "You do not have permission to access this resource.");
const invalidInvite = () => new ApiError(404, "INVITATION_NOT_FOUND", "Invitation not found or no longer valid.");

function manageableRoles(context: OrganizationContext): MemberRole[] {
  if (hasOrganizationPermission(context.role, "team:manage_admins")) return ["admin", "agent"];
  if (hasOrganizationPermission(context.role, "team:manage_agents")) return ["agent"];
  throw forbidden();
}

async function ensureActive(context: OrganizationContext) {
  requireDatabase();
  if (!await Organization.exists({ _id: context.organization._id, archivedAt: null })) {
    throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore the organization before managing its team.");
  }
}

function publicInvitation(record: MembershipDocument) {
  return {
    id: record._id.toString(),
    organizationId: record.organizationId.toString(),
    email: record.email,
    role: record.role,
    status: record.status === "pending" && record.expiresAt && record.expiresAt <= new Date() ? "expired" : record.status,
    invitedBy: record.invitedBy.toString(),
    expiresAt: record.expiresAt,
    updatedAt: record.updatedAt,
  };
}

function publicMembership(record: MembershipDocument) {
  return {
    id: record._id.toString(), organizationId: record.organizationId.toString(),
    userId: record.userId?.toString(), email: record.email,
    role: record.role, status: record.status, joinedAt: record.joinedAt,
  };
}

export async function inviteMember(context: OrganizationContext, input: InviteInput) {
  if (!manageableRoles(context).includes(input.role)) throw forbidden();
  await ensureActive(context);
  const owner = await User.findById(context.organization.ownerId).select("email");
  if (owner?.email === input.email) throw new ApiError(409, "OWNER_ALREADY_MEMBER", "The owner already has organization access.");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + inviteLifetimeMs);
  // Only expired, revoked or removed records may be reused. The unique org/email
  // index rejects duplicate active members and concurrent pending invitations.
  try {
    const record = await OrganizationMembership.findOneAndUpdate({
      organizationId: context.organization._id,
      email: input.email,
      $or: [{ status: { $in: ["revoked", "removed"] } }, { status: "pending", expiresAt: { $lte: new Date() } }],
    }, {
      $set: { role: input.role, status: "pending", invitedBy: context.actorId, inviteTokenHash: digest(token), expiresAt },
      $unset: { userId: 1, joinedAt: 1 },
    }, { upsert: true, returnDocument: "after", runValidators: true });
    return { invitation: publicInvitation(record), invitationToken: token };
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      throw new ApiError(409, "INVITATION_EXISTS", "An active membership or pending invitation already exists for this email.");
    }
    throw error;
  }
}

export async function acceptInvitation(user: UserDocument, token: string) {
  requireDatabase();
  const filter = { email: user.email, status: "pending" as const, inviteTokenHash: digest(token), expiresAt: { $gt: new Date() } };
  const invitation = await OrganizationMembership.findOne(filter);
  if (!invitation || !user.isActive) throw invalidInvite();
  const organization = await Organization.findOne({ _id: invitation.organizationId, archivedAt: null });
  if (!organization || organization.ownerId.equals(user._id)) throw invalidInvite();
  const record = await OrganizationMembership.findOneAndUpdate({
    ...filter, _id: invitation._id, organizationId: organization._id, expiresAt: { $gt: new Date() },
  }, {
    $set: { status: "active", userId: user._id, joinedAt: new Date() },
    $unset: { inviteTokenHash: 1, expiresAt: 1 },
  }, { returnDocument: "after", runValidators: true });
  if (!record) throw invalidInvite();
  return { organization: publicOrganization(organization, record.role), membership: publicMembership(record) };
}

export async function listMembers(context: OrganizationContext, { page, limit }: TeamListQuery) {
  requireDatabase();
  if (!hasOrganizationPermission(context.role, "team:read")) throw forbidden();
  const filter = { organizationId: context.organization._id, status: "active" as const };
  const [records, total] = await Promise.all([
    OrganizationMembership.find(filter).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    OrganizationMembership.countDocuments(filter),
  ]);
  const users = await User.find({ _id: { $in: [context.organization.ownerId, ...records.flatMap(member => member.userId ? [member.userId] : [])] } })
    .select("_id name email isActive");
  const accounts = new Map(users.map(user => [user._id.toString(), {
    id: user._id.toString(), name: user.name, email: user.email, isActive: user.isActive,
  }]));
  return {
    owner: { userId: context.organization.ownerId.toString(), role: "owner", user: accounts.get(context.organization.ownerId.toString()) ?? null },
    members: records.map(record => ({ ...publicMembership(record), user: accounts.get(record.userId?.toString() ?? "") ?? null })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function listInvitations(context: OrganizationContext, { page, limit }: TeamListQuery) {
  requireDatabase();
  const filter = { organizationId: context.organization._id, status: "pending" as const, role: { $in: manageableRoles(context) } };
  const [records, total] = await Promise.all([
    OrganizationMembership.find(filter).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit),
    OrganizationMembership.countDocuments(filter),
  ]);
  return { invitations: records.map(publicInvitation), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function revokeInvitation(context: OrganizationContext, id: string) {
  const roles = manageableRoles(context);
  await ensureActive(context);
  const record = await OrganizationMembership.findOneAndUpdate({
    _id: id, organizationId: context.organization._id, status: "pending", role: { $in: roles },
  }, { $set: { status: "revoked" }, $unset: { inviteTokenHash: 1, expiresAt: 1 } }, { returnDocument: "after", runValidators: true });
  if (!record) throw invalidInvite();
  return publicInvitation(record);
}

export async function changeMemberRole(context: OrganizationContext, id: string, role: MemberRole) {
  if (!hasOrganizationPermission(context.role, "team:assign_roles")) throw forbidden();
  await ensureActive(context);
  const record = await OrganizationMembership.findOneAndUpdate({
    _id: id, organizationId: context.organization._id, status: "active",
  }, { $set: { role } }, { returnDocument: "after", runValidators: true });
  if (!record) throw new ApiError(404, "MEMBER_NOT_FOUND", "Member not found.");
  return publicMembership(record);
}

export async function removeMember(context: OrganizationContext, id: string) {
  const roles = manageableRoles(context);
  await ensureActive(context);
  const record = await OrganizationMembership.findOneAndUpdate({
    _id: id, organizationId: context.organization._id, status: "active", role: { $in: roles },
  }, { $set: { status: "removed" }, $unset: { userId: 1, joinedAt: 1 } }, { returnDocument: "after", runValidators: true });
  if (!record) throw new ApiError(404, "MEMBER_NOT_FOUND", "Member not found.");
}
