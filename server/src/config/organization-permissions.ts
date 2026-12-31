import type { OrganizationRole } from "../models/organization-membership.model.js";

export type OrganizationPermission = "organization:read" | "organization:manage" | "team:read" | "team:manage_agents" | "team:manage_admins" | "team:assign_roles" | "tickets:work" | "tickets:manage" | "analytics:read" | "knowledge:manage";

const permissions: Record<OrganizationRole, readonly OrganizationPermission[]> = {
  owner: ["organization:read", "organization:manage", "team:read", "team:manage_agents", "team:manage_admins", "team:assign_roles", "tickets:work", "tickets:manage", "analytics:read", "knowledge:manage"],
  admin: ["organization:read", "team:read", "team:manage_agents", "tickets:work", "tickets:manage", "analytics:read", "knowledge:manage"],
  agent: ["organization:read", "tickets:work"],
};

export function hasOrganizationPermission(role: unknown, permission: OrganizationPermission) {
  return typeof role === "string" && Object.hasOwn(permissions, role) &&
    permissions[role as OrganizationRole].includes(permission);
}
