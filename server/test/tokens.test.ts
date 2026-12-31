import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";
import { env } from "../src/config/env.js";
import { hashRefreshToken, isRefreshToken, issueAccessToken, newRefreshToken, verifyAccessToken } from "../src/utils/tokens.js";

const userId = "507f1f77bcf86cd799439011";
const sessionId = "507f1f77bcf86cd799439012";

test("access JWT carries validated identity, session and expiry claims", () => {
  const token = issueAccessToken(userId, sessionId);
  assert.deepEqual(verifyAccessToken(token), { userId, sessionId });
  const claims = jwt.decode(token) as jwt.JwtPayload;
  assert.equal(claims.exp! - claims.iat!, env.ACCESS_TOKEN_TTL_SECONDS);
  assert.notEqual(issueAccessToken(userId, sessionId), token);
});

test("rejects expired, tampered, incorrectly signed and incorrectly scoped access tokens", () => {
  const key = Buffer.from(env.JWT_ACCESS_SECRET, "hex");
  const scope = { algorithm: "HS256", issuer: "supportiq", audience: "supportiq-api", subject: userId, expiresIn: 60 } as const;
  const payload = { sid: sessionId, kind: "access" };
  const token = issueAccessToken(userId, sessionId);
  for (const invalid of [
    token.slice(0, -2) + (token.endsWith("aa") ? "bb" : "aa"),
    jwt.sign(payload, "a-different-signing-key", scope),
    jwt.sign(payload, key, { ...scope, expiresIn: -1 }),
    jwt.sign(payload, key, { ...scope, audience: "other-api" }),
    jwt.sign({ ...payload, kind: "refresh" }, key, scope),
    jwt.sign({ ...payload, sid: "invalid-id" }, key, scope),
    jwt.sign(payload, key, { algorithm: "HS256", issuer: "supportiq", audience: "supportiq-api", subject: userId }),
  ]) {
    assert.throws(() => verifyAccessToken(invalid), { code: "INVALID_ACCESS_TOKEN" });
  }
});

test("refresh tokens are random and hashed deterministically for database lookup", () => {
  const first = newRefreshToken();
  assert.ok(isRefreshToken(first));
  assert.notEqual(first, newRefreshToken());
  assert.match(hashRefreshToken(first), /^[a-f0-9]{64}$/);
  assert.equal(hashRefreshToken(first), hashRefreshToken(first));
  assert.notEqual(hashRefreshToken(first), first);
  assert.equal(isRefreshToken(undefined), false);
  assert.equal(isRefreshToken("too-short"), false);
});
