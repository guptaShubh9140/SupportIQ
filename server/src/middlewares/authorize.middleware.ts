import type { RequestHandler } from "express";
import { hasPlatformPermission, type PlatformPermission } from "../config/permissions.js";
import { ApiError } from "../utils/api-error.js";

/** Register requireAuth before this middleware so permissions use the current database user. */
export function requirePlatformPermission(permission: PlatformPermission): RequestHandler {
  return (req, _res, next) => {
    if (!req.authUser?.isActive) {
      next(new ApiError(401, "AUTH_REQUIRED", "Authentication is required."));
      return;
    }
    if (!hasPlatformPermission(req.authUser.platformRole, permission)) {
      next(new ApiError(403, "FORBIDDEN", "You do not have permission to access this resource."));
      return;
    }
    next();
  };
}
