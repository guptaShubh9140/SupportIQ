import { env } from "./config/env.js";
import { EmailJob, EmailPreference, type Job } from "./models/email.model.js";
import { Ticket } from "./models/ticket.model.js";
import { User } from "./models/user.model.js";
import { resolveMembership } from "./middlewares/organization.middleware.js";
import { authorizeInbox } from "./services/notification.service.js";
import { ticketEmail } from "./services/email-template.js";
import { RejectedEmail, sendEmail } from "./services/mail-provider.js";
import { ApiError } from "./utils/api-error.js";

async function recipient(job: Job) {
  const { organizationId, recipientId, audience, mode, ticketId, kind } = job;
  if (job.createdAt.getTime() < Date.now() - 23 * 3600000) return;
  const preference = await EmailPreference.findOne({ organizationId, recipientId, audience, mode });
  // Never backfill events from before opt-in, even after a restart.
  if (preference ? !preference.enabled || preference.updatedAt > job.createdAt : mode !== "preview") return;
  const user = await User.findOne({ _id: recipientId, isActive: true });
  if (!user || (mode === "resend" && !user.emailVerifiedAt)) return;
  const ticket = await Ticket.findOne({ _id: ticketId, organizationId }).select("requesterId assigneeId status sla");
  if (!ticket || (audience === "customer" && !ticket.requesterId?.equals(recipientId))) return;
  if (kind === "assigned" && !ticket.assigneeId?.equals(recipientId)) return;
  if (kind === "status" && job.status !== ticket.status) return;
  if (kind === "reply" && audience === "staff" && ticket.assigneeId && !ticket.assigneeId.equals(recipientId)) return;
  try {
    await authorizeInbox(user, { organizationId: organizationId.toString(), audience });
    if (kind === "sla_reply" || kind === "sla_resolution") {
      const milestone = kind === "sla_reply" ? "reply" : "resolution";
      if (!ticket.sla || ticket.sla.cycle + "-" + milestone !== job.slaKey ||
          ["resolved", "closed"].includes(ticket.status) || (milestone === "reply" && ticket.sla.firstReplyAt)) return;
      const { role } = await resolveMembership(user._id, organizationId.toString());
      if (role === "agent" && !ticket.assigneeId?.equals(recipientId)) return;
    }
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 404) return;
    throw error;
  }
  return user.email;
}

export async function processNextEmail() {
  if (env.EMAIL_MODE === "off") return false;
  const now = Date.now();
  // An atomic lease prevents concurrent claims and expires if a process crashes.
  const job = await EmailJob.findOneAndUpdate({
    state: "queued", mode: env.EMAIL_MODE, availableAt: { $lte: new Date(now) },
  }, { $set: { availableAt: new Date(now + 60000) }, $inc: { attempts: 1 } },
  { sort: { availableAt: 1 }, returnDocument: "after" });
  if (!job) return false;
  let state: Job["state"] = "skipped";
  let providerId: string | undefined;
  try {
    if (job.attempts > 5) throw new RejectedEmail();
    const to = await recipient(job);
    if (to) {
      const message = ticketEmail(job);
      if (job.mode === "preview") state = "previewed";
      else {
        providerId = await sendEmail(to, message, "supportiq/" + job._id);
        state = "accepted";
      }
    }
  } catch (error) {
    state = error instanceof RejectedEmail || job.attempts >= 5 ? "failed" : "queued";
    if (state === "failed") console.error("Email job failed", job._id.toString());
  }
  const retry = state === "queued" ? { availableAt: new Date(Date.now() + 15000 * 2 ** (job.attempts - 1)) } : {};
  await EmailJob.updateOne({ _id: job._id, state: "queued", attempts: job.attempts },
    { $set: { state, providerId, ...retry } });
  return true;
}

export function startEmailWorker() {
  let stopped = false;
  let timer: NodeJS.Timeout;
  let running: Promise<void> | undefined;
  async function tick() {
    let delay = 3000;
    try {
      if (await processNextEmail()) delay = env.EMAIL_MODE === "preview" ? 20 : 600;
    } catch {
      console.error("Email worker unavailable. Pending jobs will retry.");
      delay = 15000;
    }
    if (!stopped) timer = setTimeout(() => { running = tick(); }, delay).unref();
  }
  if (env.EMAIL_MODE !== "off") running = tick();
  console.log("Email mode:", env.EMAIL_MODE);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
