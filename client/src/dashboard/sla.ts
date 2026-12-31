import type { Priority, Ticket } from "./data";

export type Policy = Record<Priority, { reply: number; resolution: number }>;
export type Sla = {
  priority: Priority; startedAt: string; replyDueAt: string; resolutionDueAt: string;
  firstReplyAt: string | null; replyEscalatedAt: string | null; resolutionEscalatedAt: string | null;
};

export function escalated(ticket: Pick<Ticket, "sla" | "status">) {
  return ticket.status !== "closed" && ticket.status !== "resolved" &&
    !!(ticket.sla?.replyEscalatedAt || ticket.sla?.resolutionEscalatedAt);
}

export function clockLabel(due: string, completed: string | null | undefined, stopped: boolean, now: number) {
  const deadline = Date.parse(due);
  if (completed) return Date.parse(completed) <= deadline ? "Met" : "Late";
  if (stopped) return "Stopped";
  const minutes = Math.ceil((deadline - now) / 60000);
  if (minutes <= 0) return "Overdue";
  const hours = Math.floor(minutes / 60);
  return "Due in " + (hours ? hours + "h " : "") + minutes % 60 + "m";
}
