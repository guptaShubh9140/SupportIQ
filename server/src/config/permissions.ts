import type { PlatformRole } from "../models/user.model.js";

export type PlatformPermission = "profile:read" | "organizations:manage" | "platform:admin:access" | "platform:overview:read" | "platform:users:read" | "platform:manage";

const permissionsByRole: Record<PlatformRole, readonly PlatformPermission[]> = {
  user: ["profile:read", "organizations:manage"],
  super_admin: ["profile:read", "organizations:manage", "platform:admin:access", "platform:overview:read", "platform:users:read", "platform:manage"],
};

// Reject unknown roles, including malformed values from older database records.
export function hasPlatformPermission(role: unknown, permission: PlatformPermission): boolean {
  if (typeof role !== "string" || !Object.hasOwn(permissionsByRole, role)) return false;
  return permissionsByRole[role as PlatformRole].includes(permission);
}
