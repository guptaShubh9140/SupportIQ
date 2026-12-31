import type { FeedbackReport } from "./feedback";
import type { Policy } from "./sla";
import type { AgentReport, Overview, Segment } from "./insights";
import type { WorkspaceApi } from "../workspaces/api";
import { period, queryString, type Counts, type NewTicket, type Ticket, type TicketPatch } from "./data";

export type Pagination = { total: number; page: number; totalPages: number };
type TicketResponse = { ticket: Ticket };
type Customer = { email: string; latestId: string; total: number; unresolved: number };
type Trends = { daily: { date: string; created: number; resolved: number }[] };

export function ticketApi(api: WorkspaceApi, id: string) {
  const request = api.request;
  const path = "/" + id + "/tickets";
  const analytics = "/" + id + "/analytics/";
  return {
    list: (query: string) => request<{ tickets: Ticket[]; pagination: Pagination }>(path + query),
    policy: () => request<{ policy: Policy }>("/" + id + "/sla"),
    savePolicy: (input: Policy) => request<{ policy: Policy }>("/" + id + "/sla", "PUT", input),
    counts: () => request<Counts>(path + "/counts"),
    get: (ticketId: string) => request<TicketResponse>(path + "/" + ticketId),
    create: (input: NewTicket) => request<TicketResponse>(path, "POST", input),
    update: (ticketId: string, patch: TicketPatch) => request<TicketResponse>(path + "/" + ticketId, "PATCH", patch),
    assignees: () => api.assignees(id),
    customers: (page: number) => request<{ customers: Customer[]; pagination: Pagination }>(
      path + "/customers" + queryString({ page, limit: 12 })),
    segment: (range: { from: string; to: string }, filter: Segment, page: number) =>
      request<{ tickets: Pick<Ticket, "id" | "subject" | "status" | "priority" | "createdAt">[]; pagination: Pagination }>(
        analytics + "tickets" + queryString({ from: range.from, to: range.to, ...filter, page })),
    feedback: (days: number, page: number) => request<FeedbackReport>(
      analytics + "feedback" + queryString({ ...period(days, 0), page })),
    async reports(days: number, advanced: boolean) {
      const now = Date.now();
      const query = queryString(period(days, 0, now));
      const [stats, previous, trends, team] = await Promise.all([
        request<Overview>(analytics + "overview" + query),
        request<Overview>(analytics + "overview" + queryString(period(days, days, now))),
        request<Trends>(analytics + "trends" + query),
        advanced ? request<AgentReport>(analytics + "agents" + query) : undefined,
      ]);
      return { stats, previous, team, daily: trends.daily };
    },
  };
}
export type TicketApi = ReturnType<typeof ticketApi>;
export type Assignees = Awaited<ReturnType<TicketApi["assignees"]>>;
