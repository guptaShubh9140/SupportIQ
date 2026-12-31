import { z } from "zod";
import { User } from "../models/user.model.js";
import { publicUser, requireDatabase } from "./auth.service.js";
import type { UserListQuery } from "../validators/admin.validator.js";
import { ApiError } from "../utils/api-error.js";

export async function getPlatformOverview() {
  requireDatabase();
  const [totalUsers, activeUsers, inactiveUsers, superAdmins] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ isActive: false }),
    User.countDocuments({ platformRole: "super_admin" }),
  ]);
  return { totalUsers, activeUsers, inactiveUsers, superAdmins };
}

export function searchFields(query: string | undefined, fields: string[]) {
  if (!query) return {};
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return { $or: fields.map(field => ({ [field]: pattern })) };
}

export async function listPlatformUsers({ page, limit, status, q }: UserListQuery) {
  requireDatabase();
  const filter = { ...searchFields(q, ["name", "email"]), ...(status && { isActive: status === "active" }) };
  const [users, total] = await Promise.all([
    User.find(filter)
      .select("_id name email platformRole isActive emailVerifiedAt createdAt")
      .sort({ _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    User.countDocuments(filter),
  ]);
  return { users: users.map(publicUser), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

/** Server-side operator function. Never expose this as a public registration or HTTP endpoint. */
export async function promoteExistingUser(rawEmail: string): Promise<"promoted" | "already-admin"> {
  const email = z.string().trim().toLowerCase().max(254).pipe(z.email()).parse(rawEmail);
  requireDatabase();
  const user = await User.findOne({ email, isActive: true });
  if (!user) throw new ApiError(404, "USER_NOT_FOUND", "An active account with that email was not found.");
  if (user.platformRole === "super_admin") return "already-admin";

  const result = await User.updateOne({
    _id: user._id, isActive: true, platformRole: "user",
  }, { $set: { platformRole: "super_admin" } }, { runValidators: true });
  if (result.modifiedCount !== 1) {
    throw new ApiError(409, "ROLE_UPDATE_CONFLICT", "Account state changed. Please retry.");
  }
  return "promoted";
}
