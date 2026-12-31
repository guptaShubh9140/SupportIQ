import { createHmac, randomInt, randomUUID } from "node:crypto";
import { env } from "../config/env.js";
import { EmailChallenge, EmailJob, EmailPreference } from "../models/email.model.js";
import { User, type UserDocument } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { ticketEmail } from "./email-template.js";
import { sendEmail } from "./mail-provider.js";
import type { authorizeInbox } from "./notification.service.js";

type Inbox = Awaited<ReturnType<typeof authorizeInbox>>;

export async function emailSettings(inbox: Inbox, user: UserDocument) {
  const mode = env.EMAIL_MODE;
  if (mode === "off") return { mode, enabled: false, verified: !!user.emailVerifiedAt, recent: [] };
  const scope = { ...inbox, mode };
  const preference = await EmailPreference.findOne(scope);
  const enabled = preference?.enabled ?? mode === "preview";
  // Never show an opted-out event as pending while the worker awaits its turn.
  const jobs = await EmailJob.find({ ...scope, $or: [
    { state: { $in: ["previewed", "accepted", "failed"] } },
    ...(enabled ? [{ state: "queued" as const, createdAt: { $gte: preference?.updatedAt ?? new Date(0) } }] : []),
  ] })
    .sort({ createdAt: -1, _id: -1 }).limit(8);
  return {
    mode, verified: !!user.emailVerifiedAt, enabled,
    recent: jobs.map(job => {
      const { subject, message } = ticketEmail(job);
      return { id: job._id, ticketId: job.ticketId, subject, message, state: job.state, createdAt: job.createdAt };
    }),
  };
}

function digest(user: UserDocument, code: string) {
  return createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update("email-verification:" + user._id + ":" + user.email + ":" + code).digest("hex");
}

export async function requestCode(user: UserDocument) {
  if (env.EMAIL_MODE !== "resend" || user.emailVerifiedAt) {
    throw new ApiError(409, "CODE_UNNECESSARY", "Verification is not needed.");
  }
  const code = String(randomInt(100000, 1000000));
  const now = Date.now();
  try {
    // One active challenge per account, even across different workspaces.
    await EmailChallenge.updateOne({ _id: user._id, resendAt: { $lte: new Date(now) } }, {
      $set: { address: user.email, digest: digest(user, code), attempts: 0,
        resendAt: new Date(now + 60000), expiresAt: new Date(now + 600000) },
    }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      throw new ApiError(429, "CODE_COOLDOWN", "Wait a minute before requesting another code.");
    }
    throw error;
  }
  const text = "Your SupportIQ verification code is " + code + ". It expires in 10 minutes. If you did not request it, ignore this email.";
  try {
    await sendEmail(user.email, { subject: "Verify your SupportIQ email", text, html: "<p>" + text + "</p>" },
      "verification/" + randomUUID());
  } catch {
    throw new ApiError(502, "CODE_UNAVAILABLE", "Could not send the verification email.");
  }
}

export async function setEmailPreference(inbox: Inbox, user: UserDocument, enabled: boolean, code?: string) {
  const mode = env.EMAIL_MODE;
  if (mode === "off") throw new ApiError(409, "EMAIL_DISABLED", "Email is disabled.");
  if (enabled && mode === "resend" && !user.emailVerifiedAt) {
    const filter = { _id: user._id, address: user.email, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } };
    const found = code && await EmailChallenge.findOneAndDelete({ ...filter, digest: digest(user, code) });
    if (!found) {
      if (code) await EmailChallenge.updateOne(filter, { $inc: { attempts: 1 } });
      throw new ApiError(400, "INVALID_EMAIL_CODE", "Check the code or request a new one.");
    }
    user.emailVerifiedAt = new Date();
    const saved = await User.updateOne({ _id: user._id, email: user.email, isActive: true },
      { $set: { emailVerifiedAt: user.emailVerifiedAt } });
    if (!saved.matchedCount) throw new ApiError(409, "INVALID_EMAIL_CODE", "Account changed.");
  }
  await EmailPreference.updateOne({ ...inbox, mode }, { $set: { enabled } }, { upsert: true });
  return emailSettings(inbox, user);
}
