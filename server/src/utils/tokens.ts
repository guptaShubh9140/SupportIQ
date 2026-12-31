import { createHash, randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { ApiError } from "./api-error.js";

const key = Buffer.from(env.JWT_ACCESS_SECRET, "hex");
const issuer = "supportiq";
const audience = "supportiq-api";
const objectIdPattern = /^[0-9a-f]{24}$/;

export function issueAccessToken(userId: string, sessionId: string) {
  return jwt.sign({ sid: sessionId, kind: "access" }, key, {
    algorithm: "HS256", issuer, audience, subject: userId,
    jwtid: randomUUID(), expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string): { userId: string; sessionId: string } {
  try {
    const claims = jwt.verify(token, key, { algorithms: ["HS256"], issuer, audience });
    if (typeof claims === "string" || claims.kind !== "access" ||
        typeof claims.sub !== "string" || !objectIdPattern.test(claims.sub) ||
        typeof claims.sid !== "string" || !objectIdPattern.test(claims.sid) ||
        typeof claims.exp !== "number") throw new Error("Invalid claims");
    return { userId: claims.sub, sessionId: claims.sid };
  } catch {
    throw new ApiError(401, "INVALID_ACCESS_TOKEN", "Access token is invalid or expired.");
  }
}

export function newRefreshToken() {
  return randomBytes(32).toString("base64url");
}

export function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function isRefreshToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}
