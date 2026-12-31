import { categories, sentiments } from "../classification/examples.js";
import { z } from "zod";
import { priorities, statuses } from "../models/ticket.model.js";

export const ticketId = z.string().regex(/^[a-f0-9]{24}$/i);
const details = {
  subject: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(10000),
  requesterEmail: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  priority: z.enum(priorities),
};
export const newTicket = z.strictObject({ ...details, priority: details.priority.optional() });
// Only staff creation accepts an assignee. Customer submissions keep the original strict schema.
export const staffTicket = newTicket.extend({ assigneeId: ticketId.optional() });
export const ticketPatch = z.strictObject({
  ...details, status: z.enum(statuses), assigneeId: ticketId.nullable(),
}).partial().refine(body => Object.keys(body).length > 0, "Provide a field to update.");

export const ticketQuery = z.strictObject({
  view: z.enum(["mine", "unassigned", "urgent"]).optional(),
  status: z.enum(statuses).optional(),
  priority: details.priority.optional(),
  category: z.enum(categories).optional(),
  sentiment: z.enum(sentiments).optional(),
  sla: z.literal("escalated").optional(),
  needsReview: z.enum(["true", "false"]).optional(),
  assigneeId: z.union([ticketId, z.enum(["me", "unassigned"])]).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  page: z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.int().max(10000)),
  limit: z.string().regex(/^[1-9]\d*$/).default("20").transform(Number).pipe(z.int().max(100)),
});
export type TicketInput = z.infer<typeof staffTicket>;
export type TicketPatch = z.infer<typeof ticketPatch>;
export type TicketQuery = z.infer<typeof ticketQuery>;
