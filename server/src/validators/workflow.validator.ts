import { z } from "zod";
import { categories, sentiments } from "../classification/examples.js";
import { priorities } from "../models/ticket.model.js";
import { ticketId } from "./ticket.validator.js";

export const triggers = ["created", "customer_reply", "reopened"] as const;
export const ruleInput = z.strictObject({
  name: z.string().trim().min(2).max(80),
  enabled: z.boolean(),
  order: z.int().min(1).max(100),
  trigger: z.enum(triggers),
  keywords: z.array(z.string().trim().min(1).max(60)).max(10),
  category: z.enum(categories).nullable(),
  sentiment: z.enum(sentiments).nullable(),
  priority: z.enum(priorities).nullable(),
  assignTo: ticketId.nullable(),
  setPriority: z.enum(priorities).nullable(),
  followUpMinutes: z.int().min(1).max(43200).nullable(),
}).refine(r => r.assignTo || r.setPriority || r.followUpMinutes, "Choose at least one action.");
export const revisionInput = z.strictObject({ revision: z.int().positive() });
export const ruleUpdate = revisionInput.extend({ rule: ruleInput });
export const historyQuery = z.strictObject({
  page: z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.int().max(10000)),
});
export type Rule = z.infer<typeof ruleInput>;

export function matches(rule: Rule, input: { text: string; category?: string; sentiment?: string; priority: string }) {
  if ((rule.category && rule.category !== input.category) || (rule.sentiment && rule.sentiment !== input.sentiment)
    || (rule.priority && rule.priority !== input.priority)) return false;
  const text = input.text.toLowerCase();
  return !rule.keywords.length || rule.keywords.some(keyword => text.includes(keyword.toLowerCase()));
}
