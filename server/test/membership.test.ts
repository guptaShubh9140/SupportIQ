import assert from "node:assert/strict";
import test from "node:test";
import { hasOrganizationPermission } from "../src/config/organization-permissions.js";
import { acceptInvitationSchema, changeMemberRoleSchema, inviteSchema, teamListSchema } from "../src/validators/membership.validator.js";

test("organization roles grant only scoped permissions", () => {
  assert.equal(hasOrganizationPermission("owner", "organization:manage"), true);
  assert.equal(hasOrganizationPermission("owner", "team:assign_roles"), true);
  assert.equal(hasOrganizationPermission("admin", "team:manage_agents"), true);
  assert.equal(hasOrganizationPermission("admin", "team:manage_admins"), false);
  assert.equal(hasOrganizationPermission("admin", "team:assign_roles"), false);
  assert.equal(hasOrganizationPermission("admin", "organization:manage"), false);
  assert.equal(hasOrganizationPermission("agent", "organization:read"), true);
  assert.equal(hasOrganizationPermission("agent", "team:read"), false);
  assert.equal(hasOrganizationPermission("agent", "team:manage_agents"), false);
  for (const invalid of ["super_admin", "__proto__", "constructor", null]) {
    assert.equal(hasOrganizationPermission(invalid, "organization:read"), false);
  }
});

test("team validators reject privilege injection and invalid invitation tokens", () => {
  assert.deepEqual(inviteSchema.parse({ email: " TEST@example.org ", role: "agent" }), { email: "test@example.org", role: "agent" });
  for (const body of [
    { email: "bad", role: "agent" }, { email: "test@example.org", role: "owner" },
    { email: "test@example.org", role: "super_admin" }, { email: "test@example.org", role: "agent", organizationId: "other" },
  ]) assert.equal(inviteSchema.safeParse(body).success, false);
  assert.equal(changeMemberRoleSchema.safeParse({ role: "owner" }).success, false);
  assert.equal(acceptInvitationSchema.safeParse({ token: "invalid" }).success, false);
  assert.equal(acceptInvitationSchema.safeParse({ token: "a".repeat(43), role: "admin" }).success, false);
  assert.equal(teamListSchema.safeParse({ limit: "101" }).success, false);
});
