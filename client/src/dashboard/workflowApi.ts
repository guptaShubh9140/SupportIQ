import type { Priority } from "./data";
import type { WorkspaceApi } from "../workspaces/api";
import type { Pagination } from "./ticketApi";

export const triggers = { created: "Ticket created", customer_reply: "Customer replied", reopened: "Ticket reopened" };
export type Rule = {
  name: string; order: number; trigger: keyof typeof triggers; enabled: boolean; keywords: string[];
  category: string | null; sentiment: string | null; priority: Priority | null;
  assignTo: string | null; setPriority: Priority | null; followUpMinutes: number | null;
};
export type SavedRule = Rule & { _id: string; revision: number };
type Run = Pick<Rule, "name" | "trigger"> & {
  _id: string; ticketId: string; detail: string; state: string; createdAt: string; dueAt?: string; revision: number;
};

export function draft(rules: Rule[]): Rule {
  const used = new Set(rules.map(r => r.order));
  let order = 1;
  while (used.has(order)) order++;
  return { name: "", trigger: "created", order, enabled: true, keywords: [], category: null,
    sentiment: null, priority: null, assignTo: null, setPriority: null, followUpMinutes: null };
}

// Whitelist editable fields. Never send MongoDB metadata as part of a rule.
export function editable(value: Rule): Rule {
  const { name, order, enabled, trigger, keywords, category, sentiment, priority, assignTo, setPriority, followUpMinutes } = value;
  return { name: name.trim(), order, enabled, trigger, keywords, category, sentiment, priority, assignTo, setPriority, followUpMinutes };
}

export function workflowApi(client: WorkspaceApi, org: string) {
  const base = "/" + org + "/workflows";
  return {
    list: () => client.request<{ rules: SavedRule[] }>(base),
    history: (page: number) => client.request<{ runs: Run[]; pagination: Pagination }>(base + "/history?page=" + page),
    save: (value: Rule, before?: SavedRule) => {
      const rule = editable(value);
      return before ? client.request(base + "/" + before._id, "PUT", { rule, revision: before.revision })
        : client.request(base, "POST", rule);
    },
    remove: (value: SavedRule) => client.request(base + "/" + value._id, "DELETE", { revision: value.revision }),
  };
}
export type WorkflowApi = ReturnType<typeof workflowApi>;
