import type { Message } from "../dashboard/conversation";
export type Config = { name: string; greeting: string; cloud: boolean };
export type ChatState = {
  turns: { question: string; answer: string; sources: string[] }[];
  ticket?: { id: string; status: string; linked: boolean };
  messages: Message[];
  truncated?: boolean;
};
export type Outgoing = { requestId: string; question: string; human: boolean };

export function embedCode(origin: string, orgId: string) {
  return '<script async src="' + origin + '/supportiq-widget.js" data-workspace="' + orgId + '"></script>';
}

export class ChatExpired extends Error {}
export class ChatUnavailable extends Error {}

export function chatApi(orgId: string, access?: string) {
  const root = "/api/chat/" + orgId;
  async function request<T>(path: string, token?: string, data?: object, binary = false): Promise<T> {
    const response = await fetch(root + path, {
      method: data ? "POST" : "GET", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(36000),
      headers: {
        ...(token && { "X-Chat-Token": token }),
        ...(access && { Authorization: "Bearer " + access }),
        ...(data && { "Content-Type": "application/json" }),
      }, body: data && JSON.stringify(data),
    }).catch(() => { throw new Error("Connection interrupted. Please retry."); });
    if (binary && response.ok) return await response.blob() as T;
    const result = await response.json().catch(() => null);
    if (result?.code === "CHAT_EXPIRED") throw new ChatExpired("This chat expired. Start a new one.");
    if (result?.code === "CHAT_DISABLED") throw new ChatUnavailable("Chat is currently unavailable.");
    if (response.status === 401) throw new Error("Sign in again to continue.");
    if (response.status === 429) throw new Error("Too many requests. Please wait a minute.");
    if (result?.code === "TICKET_CLOSED") throw new Error("This request is closed. Start a new chat.");
    if (!response.ok || !result?.success) throw new Error("Unable to complete the request. Please retry.");
    return result.data;
  }
  return {
    config: () => request<Config>(""),
    start: () => request<{ token: string }>("/sessions", undefined, {}),
    read: (token: string) => request<ChatState>("/messages", token),
    send: (token: string, input: Outgoing) => request<ChatState>("/messages", token, input),
    file: (token: string, message: string, file: string) =>
      request<Blob>("/messages/" + message + "/attachments/" + file, token, undefined, true),
  };
}
