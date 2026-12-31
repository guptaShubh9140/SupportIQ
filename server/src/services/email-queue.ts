import { env } from "../config/env.js";
import { EmailJob, type Job } from "../models/email.model.js";
import type { Notification } from "../models/notification.model.js";
import type { Ticket } from "../models/ticket.model.js";

type Item = InstanceType<typeof Notification>;
type Source = Pick<Job, "_id" | "organizationId" | "recipientId" | "audience" | "ticketId" | "kind" | "status" | "slaKey">;

export async function queueEmails(items: Item[], created?: InstanceType<typeof Ticket>) {
  const mode = env.EMAIL_MODE;
  if (mode === "off") return;
  const rows: Source[] = items.flatMap((item): Source[] => {
    if (item.kind === "follow_up") return [];
    const { _id, organizationId, recipientId, audience, ticketId, kind, status, slaKey } = item;
    const initialAssignment = kind === "created" && created?.assigneeId?.equals(recipientId);
    return [{ _id, organizationId, recipientId, audience, ticketId,
      kind: initialAssignment ? "assigned" : kind, status, slaKey }];
  });
  // The submitter gets a receipt without generating a self-notification in the bell.
  if (created?.requesterId) rows.push({
    _id: created._id, organizationId: created.organizationId, recipientId: created.requesterId,
    audience: "customer", ticketId: created._id, kind: "receipt", status: undefined, slaKey: undefined,
  });
  if (!rows.length) return;
  const now = new Date();
  await EmailJob.bulkWrite(rows.map(row => ({
    updateOne: {
      filter: { _id: row._id },
      update: { $setOnInsert: { ...row, mode, createdAt: now, updatedAt: now,
        state: "queued", availableAt: now, attempts: 0 } },
      upsert: true, timestamps: false,
    },
  })), { ordered: false });
}
