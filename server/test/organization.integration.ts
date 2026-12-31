import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeMembershipModel } from "../src/models/organization-membership.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { createUser, initializeUserModel } from "../src/models/user.model.js";
import { promoteExistingUser } from "../src/services/admin.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("organization CRUD is owner-scoped, protects tenants and supports archive and restore", { timeout: 60000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  const password = "sample-password-123";
  const owner = await createUser({ name: "Owner One", email: "owner@example.org", password });
  const other = await createUser({ name: "Owner Two", email: "other@example.org", password });
  await promoteExistingUser(other.email); // Platform admin still cannot access a tenant without ownership.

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
    const response = await fetch(base + "/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    return (await check(response, 200)).data.accessToken;
  }
  const request = (method: string, path = "", token?: string, body?: unknown) => fetch(base + "/organizations" + path, {
    method,
    headers: {
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  const ownerToken = await login(owner.email);
  const otherToken = await login(other.email);
  await check(await request("GET"), 401, "AUTH_REQUIRED");
  await check(await request("POST", "", ownerToken, { name: "Bad", slug: "bad", ownerId: other._id }), 400, "VALIDATION_ERROR");
  await check(await request("POST", "", ownerToken, { name: "Bad", slug: "bad slug" }), 400, "VALIDATION_ERROR");

  const createdResponse = await request("POST", "", ownerToken, { name: " Acme Support ", slug: " ACME-SUPPORT ", description: " Help desk " });
  assert.equal(createdResponse.headers.get("cache-control"), "no-store");
  const created = (await check(createdResponse, 201)).data.organization;
  assert.equal(created.name, "Acme Support");
  assert.equal(created.slug, "acme-support");
  assert.equal(created.description, "Help desk");
  assert.equal(created.ownerId, owner._id.toString());
  assert.equal(created.role, "owner");
  assert.equal(created.archivedAt, null);
  const id = created.id;
  await check(await request("POST", "", otherToken, { name: "Duplicate", slug: "ACME-SUPPORT" }), 409, "DUPLICATE_RESOURCE");
  const competitor = (await check(await request("POST", "", otherToken, { name: "Other Org", slug: "other-org" }), 201)).data.organization;
  await check(await request("POST", "", ownerToken, { name: "Second Org", slug: "second-org" }), 201);

  const ownList = (await check(await request("GET", "?page=1&limit=1", ownerToken), 200)).data;
  assert.equal(ownList.organizations.length, 1);
  assert.equal(ownList.pagination.total, 2);
  const otherList = (await check(await request("GET", "", otherToken), 200)).data;
  assert.deepEqual(otherList.organizations.map((org: { id: string }) => org.id), [competitor.id]);
  assert.equal(otherList.pagination.total, 1);
  await check(await request("GET", "?ownerId=" + other._id.toString(), ownerToken), 400, "VALIDATION_ERROR");

  await check(await request("GET", "/" + id, ownerToken), 200);
  await check(await request("GET", "/invalid", ownerToken), 400, "VALIDATION_ERROR");
  const missing = await check(await request("GET", "/507f1f77bcf86cd799439011", otherToken), 404, "ORGANIZATION_NOT_FOUND");
  const forbidden = await check(await request("GET", "/" + id, otherToken), 404, "ORGANIZATION_NOT_FOUND");
  assert.deepEqual(forbidden, missing);
  await check(await request("PATCH", "/" + id, otherToken, { description: "injected" }), 404, "ORGANIZATION_NOT_FOUND");
  await check(await request("PATCH", "/" + id + "/archive", otherToken), 404, "ORGANIZATION_NOT_FOUND");
  await check(await request("PATCH", "/" + id + "/restore", otherToken), 404, "ORGANIZATION_NOT_FOUND");
  await check(await request("PATCH", "/" + id, ownerToken, { ownerId: other._id }), 400, "VALIDATION_ERROR");
  await check(await request("PATCH", "/" + id, ownerToken, { slug: "renamed" }), 400, "VALIDATION_ERROR");
  const updated = (await check(await request("PATCH", "/" + id, ownerToken, { name: "Acme Updated", description: "" }), 200)).data.organization;
  assert.equal(updated.name, "Acme Updated");
  assert.equal(updated.description, "");
  assert.equal(updated.ownerId, owner._id.toString());
  assert.equal(updated.slug, "acme-support");

  const archived = (await check(await request("PATCH", "/" + id + "/archive", ownerToken), 200)).data.organization;
  assert.ok(archived.archivedAt);
  const repeated = (await check(await request("PATCH", "/" + id + "/archive", ownerToken), 200)).data.organization;
  assert.equal(repeated.archivedAt, archived.archivedAt);
  await check(await request("PATCH", "/" + id, ownerToken, { name: "Archived edit" }), 409, "ORGANIZATION_ARCHIVED");
  const archivedList = (await check(await request("GET", "?status=archived", ownerToken), 200)).data;
  assert.deepEqual(archivedList.organizations.map((org: { id: string }) => org.id), [id]);
  const activeList = (await check(await request("GET", "?status=active", ownerToken), 200)).data;
  assert.equal(activeList.pagination.total, 1);
  const restored = (await check(await request("PATCH", "/" + id + "/restore", ownerToken), 200)).data.organization;
  assert.equal(restored.archivedAt, null);
  await check(await request("PATCH", "/" + id, ownerToken, { description: "Restored" }), 200);
  assert.equal(await Organization.countDocuments(), 3);
  assert.equal((await Organization.findById(id).orFail()).ownerId.toString(), owner._id.toString());
});
