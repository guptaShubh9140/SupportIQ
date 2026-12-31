import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { createUser, User, type UserDocument } from "../models/user.model.js";
import { Session } from "../models/session.model.js";
import { ApiError } from "../utils/api-error.js";
import { env } from "../config/env.js";
import { hashRefreshToken, isRefreshToken, issueAccessToken, newRefreshToken } from "../utils/tokens.js";
import type { LoginInput, RegistrationInput } from "../validators/auth.validator.js";

// Keep missing-account password checks similar in cost to existing-account checks.
const DUMMY_HASH = "$2b$12$a5w5VlLGqLgcuJ3DuK9OZuoaoODELG.2qyOCLnjthVV/H3ymSTiyi";

export function requireDatabase() {
  if (mongoose.connection.readyState !== 1) {
    throw new ApiError(503, "DATABASE_UNAVAILABLE", "The database is temporarily unavailable.");
  }
}

export function publicUser(user: UserDocument) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    platformRole: user.platformRole,
    isActive: user.isActive,
    emailVerifiedAt: user.emailVerifiedAt,
    createdAt: user.createdAt,
  };
}

export async function registerUser(input: RegistrationInput) {
  requireDatabase();
  // Avoid hashing on known duplicates. The unique index still protects against races.
  if (await User.exists({ email: input.email })) {
    throw new ApiError(409, "DUPLICATE_RESOURCE", "A resource with this value already exists.");
  }

  const user = await createUser(input);
  return publicUser(user);
}

function invalidRefresh() {
  return new ApiError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired.");
}

function authResult(user: UserDocument, sessionId: string, refreshToken: string, expiresAt: Date) {
  return {
    data: {
      user: publicUser(user),
      accessToken: issueAccessToken(user._id.toString(), sessionId),
      tokenType: "Bearer",
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    },
    refreshToken,
    expiresAt,
  };
}

export async function loginUser(input: LoginInput) {
  requireDatabase();
  const user = await User.findOne({ email: input.email }).select("+passwordHash");
  const matches = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.passwordHash || !matches || !user.isActive) {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }

  const refreshToken = newRefreshToken();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  const session = await Session.create({ userId: user._id, sessionVersion: user.sessionVersion, refreshTokenHash: hashRefreshToken(refreshToken), expiresAt });
  return authResult(user, session._id.toString(), refreshToken, expiresAt);
}

export async function refreshUser(token: unknown) {
  if (!isRefreshToken(token)) throw invalidRefresh();
  requireDatabase();
  const filter = { refreshTokenHash: hashRefreshToken(token), expiresAt: { $gt: new Date() } };
  const session = await Session.findOne(filter);
  if (!session) throw invalidRefresh();
  const user = await User.findById(session.userId);
  if (!user?.isActive || user.sessionVersion !== session.sessionVersion) throw invalidRefresh();

  const replacement = newRefreshToken();
  // Atomic compare-and-swap: only one request can consume a refresh token.
  const rotated = await Session.findOneAndUpdate({
    _id: session._id,
    refreshTokenHash: filter.refreshTokenHash,
    expiresAt: { $gt: new Date() },
  }, { $set: { refreshTokenHash: hashRefreshToken(replacement) } }, { returnDocument: "after" });
  if (!rotated) throw invalidRefresh();
  return authResult(user, rotated._id.toString(), replacement, rotated.expiresAt);
}

export async function logoutUser(token: unknown) {
  if (!isRefreshToken(token)) return;
  requireDatabase();
  await Session.deleteOne({ refreshTokenHash: hashRefreshToken(token) });
}
