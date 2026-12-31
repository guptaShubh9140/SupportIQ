import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { app } from "../src/app.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { createUser, initializeUserModel, User } from "../src/models/user.model.js";
import { promoteExistingUser } from "../src/services/admin.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("RBAC checks the current database role, protects admin routes and returns safe paginated user data", { timeout: 60000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  const password = "sample-password-123";
  const regular = await createUser({ name: "Regular User", email: "regular@example.org", password });
  const admin = await createUser({ name: "Future Admin", email: "admin@example.org", password });
  const inactive = await createUser({ name: "Inactive User", email: "inactive@example.org", password });
  await User.updateOne({ _id: inactive._id }, { isActive: false });

  const server = app.listen(0, "127.0.0.1");
  t.after(async () => { await server[Symbol.asyncDispose](); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api`;

  async function check(response: Response, status: number, code?: string) {
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(body.success, status < 400);
    if (code) assert.equal(body.code, code);
    return body;
  }
  async function login(email: string): Promise<string> {
    const body = await check(await fetch(base + "/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }), 200);
    return body.data.accessToken;
  }
  const get = (path: string, token?: string, extraHeaders: Record<string, string> = {}) => fetch(base + path, {
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...extraHeaders },
  });

  await check(await get("/admin/overview"), 401, "AUTH_REQUIRED");
  await check(await get("/admin/users", "bad-token"), 401, "INVALID_ACCESS_TOKEN");
  const regularToken = await login(regular.email);
  const adminToken = await login(admin.email);
  assert.equal((await check(await get("/auth/me", regularToken), 200)).data.user.platformRole, "user");
  await check(await get("/admin/overview", regularToken), 403, "FORBIDDEN");
  await check(await get("/admin/users", regularToken, { "x-role": "super_admin" }), 403, "FORBIDDEN");
  await check(await get("/admin/overview", adminToken), 403, "FORBIDDEN");
  await check(await get("/admin/users?platformRole=super_admin", regularToken), 403, "FORBIDDEN");

  // The admin route group denies regular users before reaching any handler.
  await check(await fetch(base + "/admin/promote", {
    method: "POST",
    headers: { authorization: "Bearer " + regularToken, "content-type": "application/json" },
    body: JSON.stringify({ email: regular.email, platformRole: "super_admin" }),
  }), 403, "FORBIDDEN");
  assert.equal((await User.findById(regular._id).orFail()).platformRole, "user");

  await assert.rejects(promoteExistingUser("missing@example.org"), { code: "USER_NOT_FOUND" });
  await assert.rejects(promoteExistingUser(inactive.email), { code: "USER_NOT_FOUND" });
  // Exercise the operator CLI against the disposable fixture only.
  assert.equal(mongoose.connection.host, "127.0.0.1");
  assert.equal(mongoose.connection.name, "supportiq_test");
  assert.ok(mongoose.connection.port);
  const { stdout } = await promisify(execFile)(process.execPath, [
    "node_modules/tsx/dist/cli.mjs", "src/scripts/promote-admin.ts", " ADMIN@EXAMPLE.ORG ",
  ], { env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:${mongoose.connection.port}/supportiq_test` }, timeout: 15000, windowsHide: true });
  assert.match(stdout, /Super admin role assigned/);
  assert.equal(await promoteExistingUser(admin.email), "already-admin");
  // Existing JWTs pick up the changed role through requireAuth's database lookup.
  const overviewResponse = await get("/admin/overview", adminToken);
  assert.equal(overviewResponse.headers.get("cache-control"), "no-store");
  const overview = await check(overviewResponse, 200);
  await check(await get("/admin/metrics"), 401, "AUTH_REQUIRED");
  await check(await get("/admin/metrics", regularToken), 403, "FORBIDDEN");
  const metrics = await check(await get("/admin/metrics", adminToken), 200);
  assert.ok(metrics.data.http.completed > 0);
  assert.equal(metrics.data.reports.configured, false);
  assert.ok(!JSON.stringify(metrics).includes(admin.email));
  assert.deepEqual(overview.data, { totalUsers: 3, activeUsers: 2, inactiveUsers: 1, superAdmins: 1 });
  assert.equal((await check(await get("/auth/me", adminToken), 200)).data.user.platformRole, "super_admin");
  // No HTTP endpoint accepts role promotion, even for a super admin.
  await check(await fetch(base + "/admin/promote", {
    method: "POST",
    headers: { authorization: "Bearer " + adminToken, "content-type": "application/json" },
    body: JSON.stringify({ email: regular.email }),
  }), 404, "ROUTE_NOT_FOUND");

  const first = await check(await get("/admin/users?page=1&limit=2", adminToken), 200);
  const second = await check(await get("/admin/users?page=2&limit=2", adminToken), 200);
  assert.deepEqual(first.data.pagination, { page: 1, limit: 2, total: 3, totalPages: 2 });
  assert.equal(first.data.users.length, 2);
  assert.equal(second.data.users.length, 1);
  const allUsers = [...first.data.users, ...second.data.users];
  assert.equal(new Set(allUsers.map(user => user.id)).size, 3);
  for (const user of allUsers) {
    assert.deepEqual(Object.keys(user).sort(), [
      "createdAt", "email", "emailVerifiedAt", "id", "isActive", "name", "platformRole",
    ]);
  }
  assert.doesNotMatch(JSON.stringify(allUsers), /passwordHash|refreshToken|sample-password-123/);
  await check(await get("/admin/users?limit=101", adminToken), 400, "VALIDATION_ERROR");
  await check(await get("/admin/users?limit=1&limit=2", adminToken), 400, "VALIDATION_ERROR");

  await User.updateOne({ _id: admin._id }, { $set: { platformRole: "user" } }, { runValidators: true });
  await check(await get("/admin/overview", adminToken), 403, "FORBIDDEN");
  await check(await get("/admin/users", adminToken), 403, "FORBIDDEN");
  assert.equal((await check(await get("/auth/me", adminToken), 200)).data.user.platformRole, "user");
  await promoteExistingUser(admin.email);
  await User.updateOne({ _id: admin._id }, { $set: { isActive: false } });
  await check(await get("/admin/overview", adminToken), 401, "INVALID_SESSION");
});
