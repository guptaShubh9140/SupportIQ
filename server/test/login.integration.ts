import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { env } from "../src/config/env.js";
import { createUser, initializeUserModel, User } from "../src/models/user.model.js";
import { Session, initializeSessionModel } from "../src/models/session.model.js";
import { hashRefreshToken, verifyAccessToken } from "../src/utils/tokens.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("login, profile, refresh rotation, origin protection, expiration and logout", { timeout: 60000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  const password = "sample-password-123";
  const account = await createUser({ name: "Test Account", email: "login@example.org", password });
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/auth`;
  const login = (email: string, value = password) => fetch(base + "/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: value }),
  });
  const me = (access?: string) => fetch(base + "/me", {
    headers: access ? { authorization: "Bearer " + access } : {},
  });
  const cookiePost = (path: string, cookie?: string, origin = env.CLIENT_ORIGIN) => fetch(base + path, {
    method: "POST", headers: { ...(cookie ? { cookie } : {}), origin },
  });
  function getCookie(response: Response) {
    const cookie = response.headers.get("set-cookie");
    assert.ok(cookie);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\/api\/auth/);
    assert.match(cookie, /Max-Age=\d+/);
    return cookie.split(";")[0]!;
  }
  async function check(response: Response, status: number, code?: string) {
    assert.equal(response.status, status);
    const body = await response.json();
    if (code) assert.equal(body.code, code);
    assert.equal(body.success, status < 400);
    return body;
  }

  await check(await me(), 401, "AUTH_REQUIRED");
  await check(await me("invalid-jwt"), 401, "INVALID_ACCESS_TOKEN");
  const wrong = await check(await login("login@example.org", "wrong-password"), 401, "INVALID_CREDENTIALS");
  const missing = await check(await login("missing@example.org"), 401, "INVALID_CREDENTIALS");
  assert.deepEqual(wrong, missing);
  await User.updateOne({ _id: account._id }, { isActive: false });
  await check(await login("login@example.org"), 401, "INVALID_CREDENTIALS");
  await User.updateOne({ _id: account._id }, { isActive: true });

  const res = await login(" LOGIN@EXAMPLE.ORG ");
  const cookie = getCookie(res);
  const body = await check(res, 200);
  assert.equal(body.data.user.id, account._id.toString());
  assert.equal(body.data.tokenType, "Bearer");
  assert.equal(body.data.expiresIn, 900);
  assert.equal("refreshToken" in body.data, false);
  assert.equal("passwordHash" in body.data.user, false);
  const firstAccess = body.data.accessToken as string;
  const claims = verifyAccessToken(firstAccess);
  const saved = await Session.findById(claims.sessionId).select("+refreshTokenHash").orFail();
  assert.equal(saved.refreshTokenHash, hashRefreshToken(cookie.split("=")[1]!));
  assert.notEqual(saved.refreshTokenHash, cookie.split("=")[1]);
  assert.ok((await Session.collection.indexes()).some(index => index.expireAfterSeconds === 0));
  assert.equal((await check(await me(firstAccess), 200)).data.user.email, account.email);

  await check(await cookiePost("/refresh"), 401, "INVALID_REFRESH_TOKEN");
  await check(await cookiePost("/refresh", cookie, "https://untrusted.example.org"), 403, "UNTRUSTED_ORIGIN");
  const pair = await Promise.all([cookiePost("/refresh", cookie), cookiePost("/refresh", cookie)]);
  assert.deepEqual(pair.map(response => response.status).sort(), [200, 401]);
  const rotatedResponse = pair.find(response => response.status === 200)!;
  const rejectedResponse = pair.find(response => response.status === 401)!;
  const rotatedCookie = getCookie(rotatedResponse);
  assert.notEqual(rotatedCookie, cookie);
  const rotated = await check(rotatedResponse, 200);
  await check(rejectedResponse, 401, "INVALID_REFRESH_TOKEN");
  await check(await cookiePost("/refresh", cookie), 401, "INVALID_REFRESH_TOKEN");
  const rotatedAccess = rotated.data.accessToken as string;
  assert.notEqual(rotatedAccess, firstAccess);
  await check(await me(rotatedAccess), 200);
  const session = await Session.findById(claims.sessionId).orFail();
  assert.equal(session.expiresAt.getTime(), saved.expiresAt.getTime());

  await User.updateOne({ _id: account._id }, { isActive: false });
  await check(await me(rotatedAccess), 401, "INVALID_SESSION");
  await check(await cookiePost("/refresh", rotatedCookie), 401, "INVALID_REFRESH_TOKEN");
  await User.updateOne({ _id: account._id }, { isActive: true });

  const logout = await cookiePost("/logout", rotatedCookie);
  assert.match(logout.headers.get("set-cookie") ?? "", /supportiq_refresh=;/);
  await check(logout, 200);
  assert.equal(await Session.exists({ _id: claims.sessionId }), null);
  await check(await me(firstAccess), 401, "INVALID_SESSION");
  await check(await me(rotatedAccess), 401, "INVALID_SESSION");
  await check(await cookiePost("/refresh", rotatedCookie), 401, "INVALID_REFRESH_TOKEN");
  await check(await cookiePost("/logout"), 200);

  const later = await login(account.email);
  const expiredCookie = getCookie(later);
  const laterAccess = (await check(later, 200)).data.accessToken as string;
  await Session.updateOne({ _id: verifyAccessToken(laterAccess).sessionId }, { expiresAt: new Date(Date.now() - 1000) });
  await check(await me(laterAccess), 401, "INVALID_SESSION");
  await check(await cookiePost("/refresh", expiredCookie), 401, "INVALID_REFRESH_TOKEN");
});
