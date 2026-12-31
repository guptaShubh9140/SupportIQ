import { Types } from "mongoose";
import { z } from "zod";

const minutes = z.number().int().min(1).max(43200);
const targets = z.strictObject({ reply: minutes, resolution: minutes })
  .refine(value => value.reply <= value.resolution, "Reply must be due before or at resolution.");
export const policySchema = z.strictObject({ low: targets, medium: targets, high: targets, urgent: targets });
export type Policy = z.infer<typeof policySchema>;

export const defaultPolicy: Policy = {
  urgent: { reply: 15, resolution: 240 },
  high: { reply: 60, resolution: 480 },
  medium: { reply: 240, resolution: 1440 },
  low: { reply: 480, resolution: 2880 },
};

// Snapshot deadlines once per work cycle. Edits must not silently extend a live deadline.
export function startSla(policy: Policy = defaultPolicy, priority: keyof Policy, startedAt = new Date()) {
  const target = policy[priority];
  const due = (minutes: number) => new Date(startedAt.getTime() + minutes * 60000);
  return { cycle: new Types.ObjectId(), priority, startedAt, replyDueAt: due(target.reply), resolutionDueAt: due(target.resolution) };
}
