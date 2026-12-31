import assert from "node:assert/strict";
import test from "node:test";
import { createOrganizationSchema, organizationIdSchema, organizationListSchema, updateOrganizationSchema } from "../src/validators/organization.validator.js";

test("organization schemas normalize slugs and prevent ownership or role injection", () => {
  assert.deepEqual(createOrganizationSchema.parse({ name: " Test Company ", slug: " TEST-COMPANY ", description: " Hello " }), {
    name: "Test Company", slug: "test-company", description: "Hello",
  });
  for (const body of [
    { name: "Test", slug: "bad slug" },
    { name: "Test", slug: "test", ownerId: "507f1f77bcf86cd799439011" },
    { name: "Test", slug: "test", role: "super_admin" },
    { name: "Test", slug: "test", archivedAt: null },
  ]) assert.equal(createOrganizationSchema.safeParse(body).success, false);
  assert.equal(updateOrganizationSchema.safeParse({}).success, false);
  assert.equal(updateOrganizationSchema.safeParse({ slug: "changed-slug" }).success, false);
  assert.equal(updateOrganizationSchema.safeParse({ ownerId: "anything" }).success, false);
  assert.deepEqual(updateOrganizationSchema.parse({ description: "" }), { description: "" });
  assert.equal(organizationIdSchema.safeParse("not-an-objectid").success, false);
});

test("organization listing validates status and caps page sizes", () => {
  assert.deepEqual(organizationListSchema.parse({}), { page: 1, limit: 20, status: "all" });
  assert.deepEqual(organizationListSchema.parse({ page: "2", limit: "5", status: "archived" }), { page: 2, limit: 5, status: "archived" });
  for (const query of [{ page: "0" }, { limit: "101" }, { status: "deleted" }, { ownerId: "other" }, { limit: ["1", "2"] }]) {
    assert.equal(organizationListSchema.safeParse(query).success, false);
  }
});
