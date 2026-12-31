import type { RequestHandler } from "express";
import { env } from "../config/env.js";
import { Session } from "../models/session.model.js";
import { User, type UserDocument } from "../models/user.model.js";
import { requireDatabase } from "../services/auth.service.js";
import { ApiError } from "../utils/api-error.js";
import { verifyAccessToken } from "../utils/tokens.js";

declare global {
  namespace Express {
    interface Request {
      authUser?: UserDocument;
    }
  }
}

export const requireAuth: RequestHandler = async (req, _res, next) => {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "");
  if (!match?.[1]) throw new ApiError(401, "AUTH_REQUIRED", "A Bearer access token is required.");
  req.authUser = await authenticateToken(match[1]);
  next();
};

export async function authenticateToken(token: string) {
  const { userId, sessionId } = verifyAccessToken(token);
  requireDatabase();
  const [session, user] = await Promise.all([
    Session.findOne({ _id: sessionId, userId, expiresAt: { $gt: new Date() } }).select("sessionVersion"),
    User.findById(userId),
  ]);
  if (!session || !user?.isActive || session.sessionVersion !== user.sessionVersion) throw new ApiError(401, "INVALID_SESSION", "The session is invalid or expired.");
  return user;
}

// CORS alone does not block browser requests from changing server state.
export const requireTrustedOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.get("origin");
  if ((origin !== undefined && origin !== env.CLIENT_ORIGIN) ||
      (origin === undefined && req.get("sec-fetch-site") === "cross-site")) {
    next(new ApiError(403, "UNTRUSTED_ORIGIN", "Request origin is not allowed."));
    return;
  }
  next();
};
