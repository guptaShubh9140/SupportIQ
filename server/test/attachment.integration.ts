import { env } from "../src/config/env.js";
import { initializeNotificationModel } from "../src/models/notification.model.js";
import { createHash } from "node:crypto";
import { TicketMessage } from "../src/models/ticket-message.model.js";
import { attachRealtime } from "../src/realtime.js";
import { initializeTicketMessageModel } from "../src/models/ticket-message.model.js";
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { app } from "../src/app.js";
import { initializeMembershipModel, OrganizationMembership } from "../src/models/organization-membership.model.js";
import { initializeOrganizationModel, Organization } from "../src/models/organization.model.js";
import { initializeSessionModel } from "../src/models/session.model.js";
import { initializeTicketModel } from "../src/models/ticket.model.js";
import { initializeUserModel, createUser } from "../src/models/user.model.js";
import { loginUser } from "../src/services/auth.service.js";
import { startTestMongo } from "./helpers/local-mongo.js";

test("private attachments, limits, authenticated Cloudinary delivery and rollback", { timeout: 150000 }, async t => {
  await startTestMongo(t);
  await initializeUserModel();
  await initializeSessionModel();
  await initializeOrganizationModel();
  await initializeMembershipModel();
  await initializeTicketModel();
  await initializeNotificationModel();
  await initializeTicketMessageModel();
  async function account(name: string) {
    const input = { name, email: name + "@example.org", password: "sample-password-123" };
    const user = await createUser(input);
    const { data } = await loginUser({ email: user.email, password: input.password });
    return { id: user.id as string, token: data.accessToken, email: user.email };
  }
  const owner = await account("owner");
  const admin = await account("admin");
  const alice = await account("alice");
  const bob = await account("bob");
  const org = await Organization.create({ ownerId: owner.id, name: "First", slug: "first" });
  const other = await Organization.create({ ownerId: owner.id, name: "Second", slug: "second" });
  for (const user of [alice, bob, admin]) {
    await OrganizationMembership.create({ organizationId: org._id, userId: user.id, email: user.email,
      role: user === admin ? "admin" : "agent", status: "active", invitedBy: owner.id });
  }
  const server = app.listen(0, "127.0.0.1");
  const realtime = attachRealtime(server);
  t.after(async () => { await realtime.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/organizations/`;
  const request = (user: typeof owner | null, path = "", body?: unknown, tenant = org.id, method = body ? "PATCH" : "GET") =>
    fetch(base + tenant + "/tickets" + path, {
      method, headers: { ...(user && { authorization: "Bearer " + user.token }), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  async function check(promise: Promise<Response>, status = 200) {
    const response = await promise;
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.equal(json.success, status < 400);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return json.data;
  }

  const sam = await account("sam");
  const pat = await account("pat");
  const portal = (user: typeof owner, path = "", body?: unknown, tenant = org.id) =>
    fetch(base.replace("/api/", "/api/customer/") + tenant + "/tickets" + path, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + user.token, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const input = { subject: "Invoice", description: "Missing receipt" };

  const { ticket } = await check(portal(sam, "", input), 201);
  const path = "/" + ticket.id;
  const messages = path + "/messages";
  const file = (name = "details.txt", text = "invoice #12", type = "text/plain") =>
    new File([text], name, { type });
  const upload = (user: typeof owner, files: File[], suffix = messages, body?: string) => {
    const form = new FormData();
    if (body !== undefined) form.set("body", body);
    for (const item of files) form.append("attachments", item);
    return fetch((user === sam || user === pat ? base.replace("/api/", "/api/customer/") : base)
      + org.id + "/tickets" + suffix, {
      method: "POST", headers: { authorization: "Bearer " + user.token }, body: form,
    });
  };
  const link = (message: any, index = 0) => messages + "/" + message.id + "/attachments/" + message.attachments[index].id;
  const result = await check(upload(sam, [file(), file("report.pdf", "%PDF-1.7", "application/pdf")]), 201);
  const reply = result.message;
  assert.equal(reply.body, "");
  assert.equal(reply.attachments.length, 2);
  assert.deepEqual(Object.keys(reply.attachments[0]).sort(), ["id", "mime", "name", "size"]);
  assert.equal(reply.attachments[0].size, 11);
  const get = await request(owner, link(reply));
  assert.equal(get.status, 200, get.status === 200 ? undefined : await get.text());
  assert.match(get.headers.get("content-disposition")!, /attachment; filename="details.txt"/);
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.equal(get.headers.get("x-content-type-options"), "nosniff");
  assert.equal(await get.text(), "invoice #12");
  assert.equal(await (await portal(sam, link(reply, 1))).text(), "%PDF-1.7");
  assert.equal((await request(null, link(reply))).status, 401);
  await check(portal(pat, link(reply)), 404);
  await check(request(owner, link(reply), undefined, other.id), 404);
  assert.equal((await TicketMessage.findById(reply.id))?.attachments?.[0]?.content, undefined);
  const note = (await check(upload(alice, [file("staff.txt")], path + "/notes", "staff only"), 201)).message;
  assert.equal((await request(bob, link(note))).status, 200);
  await check(portal(sam, link(note)), 404);
  await check(portal(sam, link(note).replace(note.id, reply.id)), 404);
  const history = await check(portal(sam, messages));
  assert.deepEqual(history.messages, [reply]);
  await check(upload(alice, [file()]), 403);
  await check(upload(pat, [file()]), 404);
  await check(upload(owner, [file()], ""), 415);
  await check(portal(sam, messages, { body: "forged", attachments: [{}] }), 400);
  await check(upload(sam, [file("bad.png", "wrong", "image/png")]), 400);
  await check(upload(sam, [file("test.html")]), 400);
  await check(upload(sam, [file("empty.txt", "")]), 400);
  await check(upload(sam, [file(), file(), file(), file()]), 413);
  await check(upload(sam, [file("big.txt", "a".repeat(5 * 1024 * 1024 + 1))]), 413);
  const full = file("full.txt", "b".repeat(5 * 1024 * 1024));
  await check(upload(sam, [full, full, file()]), 413);
  assert.equal(await TicketMessage.countDocuments(), 2);

  const realFetch = globalThis.fetch;
  env.ATTACHMENT_STORAGE = "cloudinary";
  t.after(() => { globalThis.fetch = realFetch; env.ATTACHMENT_STORAGE = "mongodb"; });
  const destroyed: string[] = [];
  const uploaded: string[] = [];
  let fail = false;
  let signedDownload = "";
  let signedUpload = "";
  let expectedSignature = "";
  globalThis.fetch = async (url, options) => {
    const address = String(url);
    if (address.startsWith("http://127.0.0.1:")) return realFetch(url, options);
    if (address.startsWith("https://res.cloudinary.com/")) {
      signedDownload = address;
      return new Response("invoice #12");
    }
    const form = options!.body as FormData;
    const key = String(form.get("public_id"));
    if (address === "https://api.cloudinary.com/v1_1/test-cloud/raw/destroy") {
      destroyed.push(key);
      return Response.json({ result: "ok" });
    }
    if (address !== "https://api.cloudinary.com/v1_1/test-cloud/raw/upload"
        || form.get("type") !== "authenticated" || form.get("api_key") !== "mock-key"
        || await (form.get("file") as File).text() !== "invoice #12") throw new Error("Unexpected upload");
    uploaded.push(key);
    signedUpload = String(form.get("signature"));
    expectedSignature = createHash("sha256").update("overwrite=false&public_id=" + key
      + "&timestamp=" + form.get("timestamp") + "&type=authenticatedmock-secret").digest("hex");
    if (fail && uploaded.length === 3) return new Response("private provider error", { status: 503 });
    return Response.json({ public_id: key, resource_type: "raw", type: "authenticated" });
  };
  const cloud = (await check(upload(owner, [file()], messages, "Attached"), 201)).message;
  assert.match(uploaded[0]!, /^[a-f0-9-]+\.txt$/);
  assert.equal(signedUpload, expectedSignature);
  assert.ok(!JSON.stringify(cloud).includes(uploaded[0]!));
  await check(portal(pat, link(cloud)), 404);
  assert.equal(signedDownload, "");
  assert.equal(await (await portal(sam, link(cloud))).text(), "invoice #12");
  const signature = createHash("sha256").update(uploaded[0] + "mock-secret").digest("base64url").slice(0, 8);
  assert.equal(signedDownload, "https://res.cloudinary.com/test-cloud/raw/authenticated/s--" + signature + "--/" + uploaded[0]);
  fail = true;
  const failed = await upload(owner, [file(), file()]);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private provider error|mock-secret/);
  assert.deepEqual(destroyed, uploaded.slice(1));
  assert.equal(await TicketMessage.countDocuments(), 3);
  await check(request(owner, path, { status: "resolved" }));
  await check(request(owner, path, { status: "closed" }));
  await check(upload(sam, [file()]), 409);
  assert.equal(uploaded.length, 3);
  assert.equal(await (await portal(sam, link(reply))).text(), "invoice #12");
});
