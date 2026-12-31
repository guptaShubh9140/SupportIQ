import type { WorkspaceApi } from "../workspaces/api";
import type { Status } from "./data";

export type Audience = "staff" | "customer";
export type Notice = {
  id: string; ticketId: string; readAt: string | null; createdAt: string;
  kind: "created" | "assigned" | "reply" | "status" | "sla_reply" | "sla_resolution" | "follow_up"; status?: Status;
};
export type EmailSettings = {
  mode: "preview" | "resend" | "off"; verified: boolean; enabled: boolean;
  recent: Array<{
    id: string; ticketId: string; subject: string; message: string; createdAt: string;
    state: "queued" | "previewed" | "accepted" | "failed";
  }>;
};
export type Inbox = { notifications: Notice[]; unreadCount: number };
export type Update = { action: "new" | "read" | "read-all" | "sync"; notification?: Notice; unreadCount: number };
const limit = 8;

export function inboxApi(client: WorkspaceApi, orgId: string, audience: Audience) {
  const path = "/" + orgId + "/" + audience;
  return {
    emails: () => client.request<EmailSettings>(path + "/email", "GET", undefined, "notifications"),
    requestCode: () => client.request<void>(path + "/email/code", "POST", {}, "notifications"),
    setEmail: (enabled: boolean, code?: string) => client.request<EmailSettings>(
      path + "/email", "PATCH", { enabled, ...(code && { code }) }, "notifications"),
    list: () => client.request<Inbox>(path + "?limit=" + limit, "GET", undefined, "notifications"),
    read: (id?: string) => client.request<{ unreadCount: number }>(
      path + (id ? "/" + id + "/read" : "/read-all"), "PATCH", {}, "notifications"),
  };
}

// The server's count covers every page. Only a new alert may enter the visible window.
export function applyUpdate(current: Inbox, event: Update): Inbox {
  const item = event.notification;
  let notifications = current.notifications;
  if (item && event.action === "new" && !notifications.some(row => row.id === item.id)) {
    notifications = [item, ...notifications].slice(0, limit);
  } else if (item && event.action === "read") {
    notifications = notifications.map(row => row.id === item.id ? item : row);
  }
  return { notifications, unreadCount: event.unreadCount };
}
