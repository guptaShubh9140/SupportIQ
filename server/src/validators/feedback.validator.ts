import { z } from "zod";

export const feedbackInput = z.strictObject({
  rating: z.int().min(1).max(5),
  comment: z.string().trim().max(1000).default(""),
});
export type FeedbackInput = z.infer<typeof feedbackInput>;
