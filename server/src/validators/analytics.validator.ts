import { z } from "zod";
import { categories, sentiments } from "../classification/examples.js";
import { priorities } from "../models/ticket.model.js";

export const dayMs = 86400000;
export const dateLabel = (date: Date) => date.toISOString().slice(0, 10);

export const analyticsQuery = z.strictObject({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
}).transform(({ from, to }, ctx) => {
  if ((from === undefined) !== (to === undefined)) {
    ctx.addIssue({ code: "custom", path: [from ? "to" : "from"], message: "Supply both dates." });
    return z.NEVER;
  }
  const last = new Date(to ?? dateLabel(new Date()));
  const start = from ? new Date(from) : new Date(last.getTime() - 29 * dayMs);
  const days = (last.getTime() - start.getTime()) / dayMs + 1;
  if (days < 1 || days > 366) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "Choose a range of 1 to 366 days." });
    return z.NEVER;
  }
  return { start, end: new Date(last.getTime() + dayMs), days,
    period: { from: dateLabel(start), to: dateLabel(last), timezone: "UTC" } };
});

export type AnalyticsRange = z.infer<typeof analyticsQuery>;

export const segmentQuery = z.union([
  z.strictObject({ group: z.enum(["urgentUnassigned", "negativeActive", "review"]) }),
  z.strictObject({ group: z.literal("category"), value: z.enum([...categories, "unclassified"]) }),
  z.strictObject({ group: z.literal("sentiment"), value: z.enum([...sentiments, "unclassified"]) }),
  z.strictObject({ group: z.literal("priority"), value: z.enum(priorities) }),
]);
export type Segment = z.infer<typeof segmentQuery>;
export const segmentPage = z.string().regex(/^[1-9]\d*$/).default("1").transform(Number).pipe(z.int().max(10000));
