import type { Receipt } from "./conversation";
import type { Pagination } from "./ticketApi";

type Score = { count: number; satisfied: number; average: number | null; csat: number | null };
export type FeedbackReport = Score & {
  period: { from: string; to: string };
  ratings: { rating: number; count: number }[];
  tones: { tone: string; count: number }[];
  daily: (Score & { date: string })[];
  agents: (Score & { userId: string | null; name: string })[];
  responses: (Receipt & { id: string; subject: string; sentiment: string | null; needsReview: boolean })[];
  pagination: Pagination;
};

export const percent = (value: number | null) => value === null ? "No ratings" : value + "%";
export const responses = (count: number) => count + (count === 1 ? " response" : " responses");
