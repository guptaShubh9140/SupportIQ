import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { env } from "../src/config/env.ts";
import { createUser } from "../src/models/user.model.ts";
import { Organization } from "../src/models/organization.model.ts";
import { OrganizationMembership } from "../src/models/organization-membership.model.ts";
import { Ticket } from "../src/models/ticket.model.ts";
import { TicketMessage } from "../src/models/ticket-message.model.ts";
import { WorkflowRule } from "../src/models/workflow.model.ts";
import { Article } from "../src/models/knowledge.model.ts";
import { checkout } from "../src/services/billing.service.ts";
import { indexArticle } from "../src/services/knowledge-index.ts";
import { initialClassification } from "../src/services/ticket.service.ts";
import { classifyFeedback } from "../src/classification/classifier.ts";
import { startSla } from "../src/config/sla.ts";
import { automate } from "../src/services/workflow.service.ts";

const topics = [
  ["Download an invoice", "Where can I download an invoice for my subscription?", "Open Billing and select Payment history. Choose the payment and select Download invoice to save a PDF."],
  ["Invite a teammate", "How do I invite a teammate to my workspace?", "Open Team, choose Invite member, enter their email and select a role. Share the invitation code privately."],
  ["Reset a password", "I cannot log in. How do I reset my password?", "On the sign-in screen, select Forgot password and enter your email. Use the newest link in your inbox."],
  ["Export a report", "How can I export a report as a spreadsheet?", "In Analytics, choose your date range and select Export CSV. Open the downloaded file in your spreadsheet app."],
  ["Change notification settings", "Can I turn off email notifications?", "Open Notifications and select Email. Switch off email delivery to keep only in-app alerts."],
];
const subjects = ["Invoice missing from payment history", "Invitation code expired", "Password reset link expired",
  "CSV export missing rows", "Too many alerts", "Copy of a renewal invoice", "Invite another agent",
  "Sign-in email never arrived", "Export last month's activity", "Weekly notifications"];
const now = Date.now();
const ago = minutes => new Date(now - minutes * 60000);
export async function seed() {
  if (mongoose.connection.host !== "127.0.0.1" || mongoose.connection.name !== "supportiq_test" ||
      env.BILLING_MODE !== "demo" || env.KNOWLEDGE_PROVIDER !== "local" || await Organization.exists({})) {
    throw Error("Expected a new, empty local demo.");
  }
  const accounts = {};
  async function account(role, name) {
    const credential = { email: role + "@example.test", password: randomBytes(20).toString("hex") };
    accounts[role] = credential;
    return createUser({ name, ...credential });
  }
  const owner = await account("owner", "Maya Rao");
  const agent = await account("agent", "Arjun Shah");
  const customer = await account("customer", "Neha Das");
  const admin = await account("admin", "Sam Patel");
  admin.platformRole = "super_admin";
  await admin.save();
  const org = await Organization.create({ name: "Orbit Studio", slug: "orbit-studio", ownerId: owner._id,
    chat: { enabled: true, greeting: "How can we help with your Orbit Studio account?" } });
  const organizationId = org._id;
  await OrganizationMembership.create({ organizationId, userId: agent._id, email: agent.email, role: "agent",
    status: "active", invitedBy: owner._id, joinedAt: ago(30 * 1440) });
  await checkout(organizationId, "pro");
  for (const [title, , body] of topics) {
    await Article.create({ organizationId, title, body, chatEnabled: true, status: "published",
      ...await indexArticle(title, body, true) });
  }
  await WorkflowRule.create({ organizationId, updatedBy: owner._id, name: "Route invoice requests", order: 1,
    enabled: true, trigger: "created", keywords: ["invoice", "refund"], priority: null, category: null,
    sentiment: null, assignTo: agent.id, setPriority: "high", followUpMinutes: 60 });

  const scores = [5, 4, 5, 2, 4, 3, 5, 5, 4, 5];
  const quotes = ["", "", "Slow response", "It was okay", "Helpful support", "Excellent service"];
  // Give the charts two periods of synthetic activity and a small current queue.
  for (let i = 57; i >= 0; i--) {
    const closed = i > 6;
    const age = closed ? Math.floor((i - 6) * 0.52) * 1440 + (i * 139) % 970 + 180 : i * 7 + 2;
    const createdAt = ago(age);
    const assigned = i % 3 ? agent : owner;
    const resolvedAt = closed ? ago(age - 12 - i * 7 % 104) : null;
    const status = closed ? (i % 4 ? "resolved" : "closed") : ["open", "in_progress", "pending"][i % 3];
    const linked = i === 0 || i === 2 || i === 7 || i === 9;
    const subject = i === 0 ? "Where can I download my invoice?" : subjects[i % subjects.length];
    const [, description, answer] = topics[i % topics.length];
    const initial = initialClassification({ subject, description });
    const rating = scores[i % scores.length];
    const comment = quotes[rating];
    const sla = startSla(undefined, initial.priority, createdAt);
    const hasReply = closed || status !== "open";
    const ticket = await Ticket.create({
      ...initial, organizationId, subject, description, status, createdAt, updatedAt: resolvedAt ?? createdAt,
      createdBy: linked ? customer._id : owner._id, requesterId: linked ? customer._id : undefined,
      requesterEmail: linked ? customer.email : "customer" + i % 13 + "@example.test",
      assigneeId: i === 0 || i === 3 ? null : assigned._id,
      sla: { ...sla, firstReplyAt: hasReply ? ago(age - 5) : null },
      resolvedAt, resolvedBy: closed ? assigned._id : null, closedAt: status === "closed" ? resolvedAt : null,
      feedback: closed && i !== 7 && i % 4 !== 0 ? { rating, comment, submittedAt: resolvedAt, resolver: assigned._id,
        ...classifyFeedback(comment) } : undefined,
    });
    if (hasReply) await TicketMessage.create({ organizationId, ticketId: ticket._id, authorId: assigned._id,
      sender: "staff", kind: "reply", body: answer, createdAt: ago(age - 5) });
    if (i === 0) {
      await automate(ticket, "created");
      await TicketMessage.create({ organizationId, ticketId: ticket._id, authorId: owner._id, sender: "staff",
        kind: "note", body: "Check the invoice article before replying. This note is visible only to staff." });
    }
  }
  return { accounts, orgId: org.id };
}
