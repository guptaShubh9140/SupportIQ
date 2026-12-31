import type { Evidence } from "./knowledge";
import type { WorkspaceApi } from "../workspaces/api";
import type { Ticket } from "./data";
import type { Pagination } from "./ticketApi";

export type Receipt = { rating: number; comment: string; submittedAt: string };
export type Submission = Pick<Ticket, "id" | "subject" | "description" | "status" | "createdAt"> & {
  canRate?: boolean; feedback?: Receipt;
};
export type Attachment = { id: string; name: string; mime: string; size: number };
export type Message = {
  attachments?: Attachment[];
  id: string; sender: "staff" | "customer"; kind: "reply" | "note";
  authorId?: string; body: string; createdAt: string;
};
export type Suggestion = {
  body: string; source: "template" | "openai" | "excerpt"; sources?: Evidence[]; fallbackReason?: string;
};

export function portalApi(client: WorkspaceApi, org: string) {
  const path = "/" + org + "/tickets";
  const base = "customer/organizations";
  return {
    list: (page: number) => client.request<{ tickets: Submission[]; pagination: Pagination }>(
      path + "?page=" + page, "GET", undefined, base),
    create: (subject: string, description: string) =>
      client.request<{ ticket: Submission }>(path, "POST", { subject, description }, base),
  };
}

export function conversationApi(client: WorkspaceApi, org: string, id: string, staff: boolean) {
  const path = "/" + org + "/tickets/" + id;
  const base = staff ? "organizations" : "customer/organizations";
  return {
    get: () => client.request<{ ticket: Ticket | Submission }>(path, "GET", undefined, base),
    rate: (rating: number, comment: string) => client.request<{ feedback: Receipt }>(
      path + "/feedback", "POST", { rating, comment: comment.trim() }, base),
    history: (page: number) => client.request<{ messages: Message[]; pagination: Pagination }>(
      path + "/messages?limit=20&page=" + page, "GET", undefined, base),
    send: (kind: Message["kind"], body: string, files: File[] = []) => {
      const data = new FormData();
      if (files.length) {
        data.set("body", body);
        for (const file of files) data.append("attachments", file);
      }
      return client.request<{ message: Message }>(
        path + (kind === "note" ? "/notes" : "/messages"), "POST", files.length ? data : { body }, base);
    },
    download: (message: string, file: string) => client.request<Blob>(
      path + "/messages/" + message + "/attachments/" + file, "GET", undefined, base, true),
    suggest: (tone: string) => client.request<{ suggestion: Suggestion }>(
      path + "/suggest-reply", "POST", { tone }, base),
  };
}

export type ConversationApi = ReturnType<typeof conversationApi>;

// Both the sender's socket and the POST response can carry the same saved message.
export function mergeMessages(current: Message[], incoming: Message[], staff: boolean) {
  const messages = new Map<string, Message>();
  for (const message of [...current, ...incoming]) {
    if (staff || message.kind === "reply") messages.set(message.id, message);
  }
  return [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

// A fresh page can arrive after a reconnect or while a POST is in flight.
// Keep previously loaded pages only if they overlap the new window.
export function refreshHistory(previous: Message[], incoming: Message[], total: number, staff: boolean) {
  const oldest = incoming.at(-1);
  const contiguous = oldest && previous.some(m => m.id === oldest.id);
  const retained = contiguous || !oldest ? previous : previous.filter(m => m.createdAt >= oldest.createdAt);
  const messages = mergeMessages(retained, incoming, staff);
  const last = incoming[0];
  const covered = last ? messages.findIndex(m => m.id === last.id) + 1 : 0;
  const next = covered < total && incoming.length ? Math.floor(covered / incoming.length) + 1 : undefined;
  return { messages, next };
}

export function conversationRights(ticket: Submission | Ticket, userId: string, manager: boolean, staff: boolean) {
  const open = ticket.status !== "closed";
  const reply = open && (!staff || manager || ("assigneeId" in ticket && ticket.assigneeId === userId));
  return { reply, note: open && staff, suggest: reply && staff };
}
