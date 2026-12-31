import assert from "node:assert/strict";
import test from "node:test";
import { hasPlatformPermission } from "../src/config/permissions.js";
import { userListQuerySchema } from "../src/validators/admin.validator.js";

test("platform permission matrix grants only the permissions defined for each role", () => {
  assert.equal(hasPlatformPermission("user", "profile:read"), true);
  assert.equal(hasPlatformPermission("user", "organizations:manage"), true);
  assert.equal(hasPlatformPermission("user", "platform:admin:access"), false);
  assert.equal(hasPlatformPermission("user", "platform:overview:read"), false);
  assert.equal(hasPlatformPermission("user", "platform:users:read"), false);
  assert.equal(hasPlatformPermission("super_admin", "profile:read"), true);
  assert.equal(hasPlatformPermission("super_admin", "organizations:manage"), true);
  assert.equal(hasPlatformPermission("super_admin", "platform:admin:access"), true);
  assert.equal(hasPlatformPermission("super_admin", "platform:overview:read"), true);
  assert.equal(hasPlatformPermission("super_admin", "platform:users:read"), true);
  for (const role of [undefined, null, "admin", "owner", "agent", "constructor", "__proto__"]) {
    assert.equal(hasPlatformPermission(role, "profile:read"), false);
    assert.equal(hasPlatformPermission(role, "platform:users:read"), false);
  }
});

test("admin listing pagination is bounded and rejects invalid or repeated query parameters", () => {
  assert.deepEqual(userListQuerySchema.parse({}), { page: 1, limit: 20 });
  assert.deepEqual(userListQuerySchema.parse({ page: "2", limit: "5" }), { page: 2, limit: 5 });
  for (const query of [
    { page: "0" }, { page: "-1" }, { page: "1.5" }, { page: "10001" },
    { limit: "101" }, { limit: ["1", "2"] }, { platformRole: "super_admin" },
  ]) assert.equal(userListQuerySchema.safeParse(query).success, false);
});
