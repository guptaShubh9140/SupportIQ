import { Subscription } from "../models/billing.model.js";
import { Types } from "mongoose";
import { Organization, type OrganizationFields } from "../models/organization.model.js";
import { MEMBER_ROLES, OrganizationMembership, type OrganizationRole } from "../models/organization-membership.model.js";
import { ApiError } from "../utils/api-error.js";
import type { CreateOrganizationInput, OrganizationListQuery, UpdateOrganizationInput } from "../validators/organization.validator.js";
import { requireDatabase } from "./auth.service.js";

export function publicOrganization(organization: OrganizationFields & { _id: Types.ObjectId }, role: OrganizationRole = "owner") {
  return {
    id: organization._id.toString(),
    name: organization.name,
    slug: organization.slug,
    description: organization.description,
    ownerId: organization.ownerId.toString(),
    role,
    archivedAt: organization.archivedAt,
    createdAt: organization.createdAt,
    updatedAt: organization.updatedAt,
  };
}

function ownedFilter(ownerId: Types.ObjectId, organizationId: Types.ObjectId | string) {
  return { _id: organizationId, ownerId };
}

function notFound() {
  // Identical status for absent and inaccessible organizations.
  return new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found.");
}

export async function createOrganization(ownerId: Types.ObjectId, input: CreateOrganizationInput) {
  requireDatabase();
  return publicOrganization(await Organization.create({
    name: input.name, slug: input.slug, description: input.description, ownerId,
  }));
}

export async function listOrganizations(ownerId: Types.ObjectId, { page, limit, status }: OrganizationListQuery) {
  requireDatabase();
  const filter = {
    ownerId,
    ...(status === "active" ? { archivedAt: null } : status === "archived" ? { archivedAt: { $ne: null } } : {}),
  };
  // Combine owned and joined organizations in one paginated database query.
  const [result] = await Organization.aggregate<{
    organizations: Array<OrganizationFields & { _id: Types.ObjectId; accessRole: OrganizationRole }>;
    total: Array<{ count: number }>;
  }>([
    { $match: filter },
    { $set: { accessRole: "owner" } },
    ...(status === "archived" ? [] : [{
      $unionWith: {
        coll: OrganizationMembership.collection.name,
        pipeline: [
          { $match: { userId: ownerId, status: "active", role: { $in: MEMBER_ROLES } } },
          { $lookup: { from: Organization.collection.name, localField: "organizationId", foreignField: "_id", as: "organization" } },
          { $unwind: "$organization" },
          { $match: { "organization.archivedAt": null, "organization.ownerId": { $ne: ownerId } } },
          { $replaceWith: { $mergeObjects: ["$organization", { accessRole: "$role" }] } },
        ],
      },
    }]),
    { $facet: {
      organizations: [{ $sort: { _id: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
      total: [{ $count: "count" }],
    } },
  ]);
  const total = result?.total[0]?.count ?? 0;
  return {
    organizations: (result?.organizations ?? []).map(organization => publicOrganization(organization, organization.accessRole)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function findOwnedOrganization(ownerId: Types.ObjectId, organizationId: Types.ObjectId | string) {
  requireDatabase();
  const organization = await Organization.findOne(ownedFilter(ownerId, organizationId));
  if (!organization) throw notFound();
  return organization;
}

export async function updateOrganization(ownerId: Types.ObjectId, organizationId: Types.ObjectId, input: UpdateOrganizationInput) {
  requireDatabase();
  const changes = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
  };
  const updated = await Organization.findOneAndUpdate({
    ...ownedFilter(ownerId, organizationId), archivedAt: null,
  }, { $set: changes }, { returnDocument: "after", runValidators: true });
  if (updated) return publicOrganization(updated);
  await findOwnedOrganization(ownerId, organizationId);
  throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore the organization before editing it.");
}

export async function checkArchiveBilling(organizationId: Types.ObjectId) {
  if (await Subscription.exists({ organizationId, mode: { $in: ["test", "live"] }, open: true, cancelAtEnd: false })) {
    throw new ApiError(409, "BILLING_OPEN", "Cancel the subscription or checkout before archiving.");
  }
}

export async function setOrganizationArchived(ownerId: Types.ObjectId, organizationId: Types.ObjectId, archived: boolean) {
  requireDatabase();
  if (archived) {
    await findOwnedOrganization(ownerId, organizationId);
    await checkArchiveBilling(organizationId);
  }
  const updated = await Organization.findOneAndUpdate({
    ...ownedFilter(ownerId, organizationId), platformArchived: { $ne: true }, archivedAt: archived ? null : { $ne: null },
  }, { $set: { archivedAt: archived ? new Date() : null } }, { returnDocument: "after", runValidators: true });
  // Repeated archive/restore is safe and preserves the original archive timestamp.
  const result = updated ?? await findOwnedOrganization(ownerId, organizationId);
  if (!archived && result.platformArchived) throw new ApiError(409, "PLATFORM_ARCHIVED", "Contact platform support to restore this workspace.");
  return publicOrganization(result);
}
