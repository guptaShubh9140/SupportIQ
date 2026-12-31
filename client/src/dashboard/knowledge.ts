import type { WorkspaceApi } from "../workspaces/api";

export type ArticleInput = { chatEnabled?: boolean; title: string; body: string; status: "draft" | "published" };
export type Article = ArticleInput & {
  id: string; updatedAt: string; revision: number; index: "local" | "semantic" | "none";
};
export type Evidence = { articleId: string; revision: number; title: string; excerpt: string; passage: number };
export type Answer = { answer: string; sources: Evidence[]; source: "none" | "openai" | "excerpt"; degraded: boolean };
type Catalog = { articles: Omit<Article, "body">[]; total: number; pages: number; provider: "local" | "openai" };

export function knowledgeApi(client: WorkspaceApi, org: string) {
  const root = "/" + org + "/knowledge";
  return {
    list: (q: string, status: string, page: number) => {
      const query = new URLSearchParams({ q: q.trim(), page: String(page) });
      if (status) query.set("status", status);
      return client.request<Catalog>(root + "?" + query);
    },
    read: (id: string) => client.request<{ article: Article }>(root + "/" + id),
    save: (input: ArticleInput, existing?: Article) => existing
      ? client.request<{ article: Article }>(root + "/" + existing.id, "PUT", { ...input, revision: existing.revision })
      : client.request<{ article: Article }>(root, "POST", input),
    remove: (item: Article) => client.request<void>(root + "/" + item.id, "DELETE", { revision: item.revision }),
    ask: (question: string) => client.request<Answer>(root + "/ask", "POST", { question: question.trim() }),
  };
}
export type KnowledgeApi = ReturnType<typeof knowledgeApi>;
