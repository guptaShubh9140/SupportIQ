export type Page = { page: number; total: number; totalPages: number; limit: number };
export type UserRow = { id: string; name: string; email: string; isActive: boolean; platformRole: string; createdAt: string };
export type WorkspaceRow = { id: string; name: string; owner: string; slug: string; plan: string; archived: boolean; platformArchived: boolean };
export type Subscription = { id: string; name: string; plan: string; status: string; amount: number; paidCount: number;
  cancelAtEnd: boolean; currentEnd?: string | null; createdAt: string };
export type EventRow = { _id: string; actor: string; actorId: string; target: string; targetId: string; name: string;
  reason: string; action: string; outcome: string; createdAt: string };
export type Overview = {
  totalUsers: number; activeUsers: number; inactiveUsers: number; superAdmins: number;
  workspaces: number; archived: number; tickets: number; activeTickets: number;
  mode: string; days: number; plans: { free: number; pro: number; enterprise: number };
  monthlyValue: number; gross: number; captures: number;
  daily: { date: string; users: number; tickets: number }[];
};
export type Metrics = {
  database: boolean;
  http: { uptimeSeconds: number; active: number; completed: number; aborted: number; serverErrors: number;
    clientErrors: number; limited: number; meanMs: number; latency: { upperBoundsMs: (number | null)[]; counts: number[] } };
  reports: { configured: boolean; ready: boolean; hits: number; misses: number; bypasses: number; failures: number; shared: number };
};
export type Change = { kind: "users" | "workspaces"; id: string; name: string; info: string; enable: boolean };
export const tabs = {
  overview: "Overview", users: "Users", workspaces: "Workspaces",
  subscriptions: "Subscriptions", audit: "Audit log", metrics: "System health",
};
export type Tab = keyof typeof tabs;
export type DirectoryTab = Exclude<Tab, "overview" | "metrics">;
export type Directory = { pagination: Page } & (
  { users: UserRow[] } | { workspaces: WorkspaceRow[] } |
  { subscriptions: Subscription[]; mode: string } | { events: EventRow[] }
);
const errors: Record<string, string> = {
  BILLING_OPEN: "The owner must cancel the open checkout or subscription before archiving.",
  PROTECTED_ACCOUNT: "Platform administrator accounts are protected.",
  ADMIN_CONFLICT: "The status has changed. Refresh this page to see the latest status.",
  RATE_LIMIT_EXCEEDED: "Too many requests. Please wait a moment.",
  VALIDATION_ERROR: "Check your search or reason and try again.",
};

export function platformApi(token: string) {
  async function request<T>(path: string, body?: object): Promise<T> {
    const response = await fetch("/api/admin/" + path, {
      method: body ? "PATCH" : "GET", signal: AbortSignal.timeout(15000), cache: "no-store",
      headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(errors[result.code] ??
      (response.status === 401 || response.status === 403 ? "Platform access unavailable. Sign in again." :
        "Unable to confirm the request. Refresh to check the current state."));
    return result.data;
  }
  return {
    overview: (days: number) => request<Overview>("analytics?days=" + days),
    metrics: () => request<Metrics>("metrics"),
    list: (tab: DirectoryTab, page: number, search: string, filter: string) => {
      const query = new URLSearchParams({ page: String(page), limit: "10" });
      if (search.trim()) query.set("q", search.trim());
      if (filter) query.set(tab === "subscriptions" ? "plan" : tab === "audit" ? "target" : "status", filter);
      return request<Directory>(tab + "?" + query);
    },
    update: (change: Change, reason: string) => request<void>(change.kind + "/" + change.id + "/status",
      change.kind === "users" ? { active: change.enable, reason } : { archived: !change.enable, reason }),
  };
}
export type PlatformApi = ReturnType<typeof platformApi>;
export const number = (value: number) => value.toLocaleString("en-IN");
export const money = (paise: number) => (paise / 100).toLocaleString("en-IN",
  { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const day = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const actionName = (change: Change) => change.kind === "users" ?
  (change.enable ? "Reactivate" : "Suspend") : (change.enable ? "Restore" : "Archive");
