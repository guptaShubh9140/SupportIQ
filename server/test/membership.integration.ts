import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { OrganizationMembership, initializeMembershipModel } from "../src/models/organization-membership.model.js";
import { initializeOrganizationModel } from "../src/models/organization.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { createUser, initializeUserModel } from "../src/models/user.model.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("team invitations, live roles, revocation, expiration, membership removal and tenant isolation", { timeout: 90000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  const password = "sample-password-123";
  const owner = await createUser({ name: "Owner", email: "owner@example.org", password });
  const admin = await createUser({ name: "Admin", email: "admin@example.org", password });
  const agent = await createUser({ name: "Agent", email: "agent@example.org", password });
  const stranger = await createUser({ name: "Stranger", email: "stranger@example.org", password });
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
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    return (await check(response, 200)).data.accessToken;
  }
  const request = (method: string, path: string, token?: string, body?: unknown) => fetch(base + "/organizations" + path, {
    method,
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const ownerToken = await login(owner.email);
  const adminToken = await login(admin.email);
  const agentToken = await login(agent.email);
  const strangerToken = await login(stranger.email);
  const organization = (await check(await request("POST", "", ownerToken, { name: "Workspace One", slug: "workspace-one" }), 201)).data.organization;
  const other = (await check(await request("POST", "", strangerToken, { name: "Workspace Two", slug: "workspace-two" }), 201)).data.organization;
  const path = "/" + organization.id;
  const otherPath = "/" + other.id;
  const accept = (token: string, invitationToken: string) => request("POST", "/invitations/accept", token, { token: invitationToken });
  const invite = (sender: string, email: string, role: string, orgPath = path) =>
    request("POST", orgPath + "/invitations", sender, { email, role });
  await check(await request("GET", path, adminToken), 404, "ORGANIZATION_NOT_FOUND");
  await check(await invite(ownerToken, owner.email, "agent"), 409, "OWNER_ALREADY_MEMBER");
  await check(await invite(ownerToken, admin.email, "owner"), 400, "VALIDATION_ERROR");
  const invitationResponse = await invite(ownerToken, admin.email, "admin");
  assert.equal(invitationResponse.headers.get("cache-control"), "no-store");
  const invited = (await check(invitationResponse, 201)).data;
  const adminMemberId = invited.invitation.id;
  const raw = invited.invitationToken as string;
  assert.match(raw, /^[A-Za-z0-9_-]{43}$/);
  const stored = await OrganizationMembership.findById(adminMemberId).select("+inviteTokenHash").orFail();
  assert.equal(stored.inviteTokenHash, createHash("sha256").update(raw).digest("hex"));
  assert.notEqual(stored.inviteTokenHash, raw);
  const pending = (await check(await request("GET", path + "/invitations", ownerToken), 200)).data;
  assert.equal(pending.invitations.length, 1);
  assert.doesNotMatch(JSON.stringify(pending), new RegExp(raw));
  assert.equal("inviteTokenHash" in pending.invitations[0], false);
  await check(await invite(ownerToken, admin.email, "admin"), 409, "INVITATION_EXISTS");
  await check(await accept(strangerToken, raw), 404, "INVITATION_NOT_FOUND");
  const competing = await Promise.all([accept(adminToken, raw), accept(adminToken, raw)]);
  assert.deepEqual(competing.map(result => result.status).sort(), [200, 404]);
  for (const response of competing) {
    const body = await response.json();
    if (response.status === 200) {
      assert.equal(body.data.organization.role, "admin");
      assert.equal(body.data.membership.userId, admin._id.toString());
    } else assert.equal(body.code, "INVITATION_NOT_FOUND");
  }
  assert.equal((await OrganizationMembership.findById(adminMemberId).select("+inviteTokenHash").orFail()).inviteTokenHash, undefined);
  await check(await accept(adminToken, raw), 404, "INVITATION_NOT_FOUND");
  assert.equal((await check(await request("GET", path, adminToken), 200)).data.organization.role, "admin");
  await check(await request("PATCH", path, adminToken, { name: "Blocked edit" }), 403, "FORBIDDEN");
  await check(await invite(adminToken, agent.email, "admin"), 403, "FORBIDDEN");
  const agentInvite = (await check(await invite(adminToken, agent.email, "agent"), 201)).data;
  const agentId = agentInvite.invitation.id;
  await check(await accept(agentToken, agentInvite.invitationToken), 200);
  assert.equal((await check(await request("GET", path, agentToken), 200)).data.organization.role, "agent");
  await check(await request("GET", path + "/members", agentToken), 403, "FORBIDDEN");
  await check(await invite(agentToken, stranger.email, "agent"), 403, "FORBIDDEN");
  await check(await request("PATCH", path + "/members/" + agentId, adminToken, { role: "admin" }), 403, "FORBIDDEN");
  await check(await request("DELETE", path + "/members/" + adminMemberId, adminToken), 404, "MEMBER_NOT_FOUND");
  await check(await request("DELETE", otherPath + "/members/" + agentId, strangerToken), 404, "MEMBER_NOT_FOUND");
  const team = (await check(await request("GET", path + "/members?limit=1", adminToken), 200)).data;
  assert.equal(team.owner.userId, owner._id.toString());
  assert.equal(team.owner.role, "owner");
  assert.equal(team.pagination.total, 2);
  assert.equal(team.members.length, 1);
  assert.doesNotMatch(JSON.stringify(team), /passwordHash|inviteTokenHash/);

  // Membership permissions are loaded live, so an old JWT cannot retain a removed role.
  await check(await request("PATCH", path + "/members/" + adminMemberId, ownerToken, { role: "agent" }), 200);
  await check(await invite(adminToken, stranger.email, "agent"), 403, "FORBIDDEN");
  await check(await request("PATCH", path + "/members/" + adminMemberId, ownerToken, { role: "admin" }), 200);
  const secondInvite = (await check(await invite(strangerToken, admin.email, "agent", otherPath), 201)).data;
  await check(await accept(adminToken, secondInvite.invitationToken), 200);
  const orgList = (await check(await request("GET", "?page=1&limit=10", adminToken), 200)).data;
  assert.equal(orgList.pagination.total, 2);
  const roleById = Object.fromEntries(orgList.organizations.map((org: { id: string; role: string }) => [org.id, org.role]));
  assert.equal(roleById[organization.id], "admin");
  assert.equal(roleById[other.id], "agent");
  await check(await request("GET", otherPath + "/members", adminToken), 403, "FORBIDDEN");
  await check(await request("PATCH", path + "/archive", ownerToken), 200);
  await check(await request("GET", path, adminToken), 404, "ORGANIZATION_NOT_FOUND");
  await check(await invite(ownerToken, stranger.email, "agent"), 409, "ORGANIZATION_ARCHIVED");
  const visible = (await check(await request("GET", "", adminToken), 200)).data;
  assert.equal(visible.pagination.total, 1);
  await check(await request("PATCH", path + "/restore", ownerToken), 200);
  await check(await request("DELETE", path + "/members/" + agentId, adminToken), 200);
  await check(await request("GET", path, agentToken), 404, "ORGANIZATION_NOT_FOUND");

  const reinvited = (await check(await invite(ownerToken, agent.email, "agent"), 201)).data;
  await check(await request("DELETE", path + "/invitations/" + reinvited.invitation.id, ownerToken), 200);
  await check(await accept(agentToken, reinvited.invitationToken), 404, "INVITATION_NOT_FOUND");
  const expiring = (await check(await invite(ownerToken, agent.email, "agent"), 201)).data;
  await OrganizationMembership.updateOne({ _id: expiring.invitation.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await check(await accept(agentToken, expiring.invitationToken), 404, "INVITATION_NOT_FOUND");
  const renewed = (await check(await invite(ownerToken, agent.email, "agent"), 201)).data;
  await check(await accept(agentToken, expiring.invitationToken), 404, "INVITATION_NOT_FOUND");
  await check(await accept(agentToken, renewed.invitationToken), 200);
  assert.equal(await OrganizationMembership.countDocuments({ organizationId: organization.id, status: "active" }), 2);
});
