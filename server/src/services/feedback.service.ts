import type { Types } from "mongoose";
import { classifyFeedback } from "../classification/classifier.js";
import { Ticket } from "../models/ticket.model.js";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { dateLabel, dayMs, type AnalyticsRange } from "../validators/analytics.validator.js";
import type { FeedbackInput } from "../validators/feedback.validator.js";
import { ticketChanged } from "./notification.service.js";

export async function saveFeedback(scope: { organizationId: string; requesterId: Types.ObjectId }, id: string, input: FeedbackInput) {
  const filter = { _id: id, ...scope };
  const ticket = await Ticket.findOne(filter).select("status resolvedBy __v +feedback");
  if (!ticket) throw new ApiError(404, "TICKET_NOT_FOUND", "Ticket not found.");
  if (ticket.feedback) throw new ApiError(409, "ALREADY_RATED", "This request already has a rating.");
  if (!["resolved", "closed"].includes(ticket.status) || ticket.resolvedBy?.equals(scope.requesterId)) {
    throw new ApiError(409, "NOT_RATEABLE", "You can rate a request after someone else resolves it.");
  }

  // Capture the resolver at submission. A later reopening can clear resolvedBy.
  const receipt = { ...input, submittedAt: new Date() };
  const feedback = { ...receipt, resolver: ticket.resolvedBy ?? null, ...classifyFeedback(input.comment) };
  const updated = await Ticket.findOneAndUpdate({
    ...filter, __v: ticket.__v, status: ticket.status, feedback: { $exists: false },
  }, { $set: { feedback }, $inc: { __v: 1 } }, { runValidators: true, returnDocument: "after" });
  if (!updated) throw new ApiError(409, "TICKET_CHANGED", "This request changed. Refresh it before trying again.");
  ticketChanged(updated, true);
  return receipt;
}

type Score = { count: number; stars: number; satisfied: number };
function score({ count, stars, satisfied }: Score) {
  return { count, satisfied, average: count ? Math.round(100 * stars / count) / 100 : null,
    csat: count ? Math.round(1000 * satisfied / count) / 10 : null };
}
const sums = {
  count: { $sum: 1 }, stars: { $sum: "$feedback.rating" },
  satisfied: { $sum: { $cond: [{ $gte: ["$feedback.rating", 4] }, 1, 0] } },
};
type Facets = {
  scores: Score[];
  days: (Score & { _id: string })[];
  agents: (Score & { _id: Types.ObjectId | null })[];
  ratings: { _id: number; count: number }[];
  tones: { _id: string; count: number }[];
  responses: { id: Types.ObjectId; subject: string; rating: number; comment: string; submittedAt: Date;
    sentiment: string | null; needsReview: boolean }[];
};

export async function feedbackReport(organizationId: Types.ObjectId, range: AnalyticsRange, page: number) {
  const limit = 10;
  const [result] = await Ticket.aggregate<Facets>([
    { $match: { organizationId, "feedback.submittedAt": { $gte: range.start, $lt: range.end } } },
    { $sort: { "feedback.submittedAt": -1, _id: -1 } },
    { $facet: {
      scores: [{ $group: { _id: null, ...sums } }],
      days: [{ $group: { _id: { $dateToString: { date: "$feedback.submittedAt", format: "%Y-%m-%d", timezone: "UTC" } }, ...sums } }],
      agents: [{ $group: { _id: "$feedback.resolver", ...sums } }, { $sort: { count: -1, _id: 1 } }],
      ratings: [{ $group: { _id: "$feedback.rating", count: { $sum: 1 } } }],
      tones: [{ $match: { "feedback.comment": { $ne: "" } } },
        { $group: { _id: { $ifNull: ["$feedback.sentiment", "uncertain"] }, count: { $sum: 1 } } }],
      responses: [{ $skip: (page - 1) * limit }, { $limit: limit },
        { $project: { _id: 0, id: "$_id", subject: 1, rating: "$feedback.rating", comment: "$feedback.comment",
          submittedAt: "$feedback.submittedAt", sentiment: "$feedback.sentiment", needsReview: "$feedback.needsReview" } }],
    } },
  ]);
  if (!result) throw new ApiError(500, "REPORT_UNAVAILABLE", "Unable to load feedback.");
  const empty = { count: 0, satisfied: 0, stars: 0 };
  const overall = score(result.scores[0] ?? empty);
  const users = await User.find({ _id: { $in: result.agents.flatMap(a => a._id ? [a._id] : []) } }).select("name").lean();
  const names = new Map(users.map(user => [user._id.toString(), user.name]));
  const days = new Map(result.days.map(row => [row._id, row]));
  return {
    ...overall,
    ratings: [5, 4, 3, 2, 1].map(rating => ({ rating, count: result.ratings.find(r => r._id === rating)?.count ?? 0 })),
    tones: ["positive", "neutral", "negative", "uncertain"].map(tone => ({
      tone, count: result.tones.find(t => t._id === tone)?.count ?? 0,
    })),
    agents: result.agents.map(row => ({ userId: row._id, name: row._id ? names.get(row._id.toString()) ?? "Former member" : "Unattributed", ...score(row) })),
    daily: Array.from({ length: range.days }, (_, i) => {
      const date = dateLabel(new Date(range.start.getTime() + i * dayMs));
      return { date, ...score(days.get(date) ?? empty) };
    }),
    responses: result.responses, pagination: { page, limit, total: overall.count, totalPages: Math.ceil(overall.count / limit) },
  };
}
