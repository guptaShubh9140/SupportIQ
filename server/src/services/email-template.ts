import { env } from "../config/env.js";
import type { Job } from "../models/email.model.js";

export type Mail = { subject: string; text: string; html: string };
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const titles = {
  receipt: "We received your request",
  created: "New support ticket",
  assigned: "Ticket assigned to you",
  reply: "New reply",
  status: "Ticket status changed",
  sla_reply: "First reply overdue",
  sla_resolution: "Resolution overdue",
};

// Avoid putting ticket contents, names, internal notes or file links into mail.
export function ticketEmail(job: Pick<Job, "kind" | "status" | "ticketId" | "audience" | "organizationId">) {
  const { kind, status, ticketId, audience, organizationId } = job;
  const customer = audience === "customer";
  const reference = "#" + ticketId.toString().slice(-6).toUpperCase();
  const message = {
    receipt: "Your request is in the support queue. You can follow its progress or add details in the customer portal.",
    created: "A new ticket is waiting for review in your workspace.",
    assigned: "You are now responsible for this ticket. Review the conversation and its deadlines.",
    reply: customer ? "The support team replied to your request." : "The customer added a reply to this ticket.",
    status: "The ticket status changed to " + status?.replaceAll("_", " ") + ".",
    sla_reply: "The first response deadline passed. Review the ticket and follow up with the customer.",
    sla_resolution: "The resolution deadline passed. Review the remaining work and update the customer.",
  }[kind];
  const url = env.CLIENT_ORIGIN + "/#/" + (customer ? "support" : "tickets") + "/" + organizationId + "/" + ticketId;
  const subject = titles[kind] + " " + reference;
  const footer = "Manage email alerts in SupportIQ under Notifications > Email.";
  const text = [subject, message, "Open ticket " + url, footer].join("\n\n");
  const html = `<div style="background:#f5f6fc;padding:24px;font:16px/1.6 Arial,sans-serif;color:#20243b">
    <div style="margin:auto;max-width:520px;background:#fff;padding:28px;border-radius:16px">
      <strong style="color:#6242d9">SupportIQ</strong>
      <h1 style="font-size:22px;line-height:1.3">${escape(subject)}</h1>
      <p>${escape(message)}</p>
      <a style="display:inline-block;background:#6242d9;color:white;padding:10px 18px;border-radius:8px;text-decoration:none" href="${escape(url)}">Open ticket</a>
      <p style="font-size:12px;color:#5d6278;margin-top:24px">${escape(footer)}</p>
    </div></div>`;
  return { subject, message, text, html };
}
