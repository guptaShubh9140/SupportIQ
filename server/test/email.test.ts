import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { env, parseEnv } from "../src/config/env.js";
import { ticketEmail } from "../src/services/email-template.js";
import { sendEmail, RejectedEmail } from "../src/services/mail-provider.js";

test("external email requires a sender, API key and explicit mode", async () => {
  const base = { JWT_ACCESS_SECRET: "ab".repeat(32) };
  assert.equal(parseEnv(base).EMAIL_MODE, "preview");
  assert.equal(parseEnv({ ...base, EMAIL_MODE: "off" }).EMAIL_MODE, "off");
  const live = { ...base, EMAIL_MODE: "resend", RESEND_API_KEY: "key", EMAIL_FROM: "support@example.org" };
  assert.equal(parseEnv(live).EMAIL_MODE, "resend");
  assert.throws(() => parseEnv({ ...live, EMAIL_FROM: "malformed" }), /EMAIL_FROM/);
  assert.throws(() => parseEnv({ ...live, RESEND_API_KEY: "" }), /RESEND_API_KEY/);
  assert.throws(() => parseEnv({ ...live, EMAIL_MODE: "unknown" }), /EMAIL_MODE/);
  await assert.rejects(sendEmail("example@example.org", { subject: "Test", text: "", html: "" }, "test"), RejectedEmail);
});

test("templates link to the correct audience and include readable plain text", () => {
  const ids = { organizationId: new Types.ObjectId(), ticketId: new Types.ObjectId() };
  for (const kind of ["receipt", "created", "assigned", "reply", "status", "sla_reply", "sla_resolution"] as const) {
    const audience = kind === "receipt" || kind === "reply" ? "customer" : "staff";
    const route = audience === "customer" ? "support" : "tickets";
    const url = env.CLIENT_ORIGIN + "/#/" + route + "/" + ids.organizationId + "/" + ids.ticketId;
    const message = ticketEmail({ ...ids, kind, status: "in_progress", audience });
    assert.ok(message.text.includes(url));
    assert.ok(message.html.includes('href="' + url + '"'));
    assert.ok(message.text.includes(message.subject));
    assert.ok(message.subject.endsWith("#" + ids.ticketId.toString().slice(-6).toUpperCase()));
    if (kind === "status") assert.match(message.text, /in progress/);
  }
});
