import type { Sla } from "./sla";

export const pages = {
  workflows: "Automations", billing: "Billing", overview: "Overview", knowledge: "Knowledge base", tickets: "All tickets", customers: "Customers", team: "Team",
  workspaces: "Workspaces", reports: "Analytics", mine: "My tickets", unassigned: "Unassigned", urgent: "High priority",
};
export type Page = keyof typeof pages;
export const statuses = ["open", "in_progress", "pending", "resolved", "closed"] as const;
export const priorities = ["low", "medium", "high", "urgent"] as const;
export type Status = typeof statuses[number];
export type Priority = typeof priorities[number];
export type Queue = "mine" | "urgent" | "unassigned";
export type Counts = Record<Queue, number>;
export type Details = { requesterEmail: string; subject: string; description: string };
export type NewTicket = Details & { priority?: Priority; assigneeId?: string };
export type TicketPatch = Partial<Details> & { priority?: Priority; assigneeId?: string | null; status?: Status };
export type Ticket = Details & {
  id: string; status: Status; priority: Priority; prioritySource?: "model" | "manual" | "workflow";
  sla?: Sla; resolvedAt?: string | null;
  chatId?: string; requesterId?: string; assigneeId: string | null; createdAt: string; updatedAt: string;
  classification?: { category: string; sentiment: string; suggestedPriority: Priority; needsReview: boolean };
};

export function label(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ");
}

export const reference = (id: string) => "#" + id.slice(-6).toUpperCase();

export function elapsed(date: string) {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000));
  if (!min) return "Just now";
  if (min < 60) return min + "m ago";
  if (min < 1440) return Math.floor(min / 60) + "h ago";
  return Math.floor(min / 1440) + "d ago";
}

export function actions(ticket: Ticket, manager: boolean, userId: string) {
  const closed = ticket.status === "closed";
  return {
    edit: manager && !closed,
    claim: !manager && !ticket.assigneeId && !closed && ticket.status !== "resolved",
    status: !closed && (manager || ticket.assigneeId === userId),
    reopen: manager && closed,
    choices: statuses.filter(s => s !== "closed" || ticket.status === "resolved"),
  };
}

// Send only changed fields so an unrelated edit doesn't override model priority or assignment.
export function changes(ticket: Ticket, values: TicketPatch): TicketPatch {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) =>
    value !== undefined && value !== ticket[key as keyof TicketPatch]));
}

export function queryString(filters: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    const text = String(value ?? "").trim();
    if (text) params.set(key, text);
  }
  return "?" + params.toString();
}

export function period(days: number, offset = 0, now = Date.now()) {
  const date = (age: number) => new Date(now - age * 86400000).toISOString().slice(0, 10);
  return { from: date(offset + days - 1), to: date(offset) };
}
