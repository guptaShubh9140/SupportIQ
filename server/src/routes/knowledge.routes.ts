import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { organizationContext, requireOrganizationPermission } from "../middlewares/organization.middleware.js";
import { Article } from "../models/knowledge.model.js";
import { indexArticle } from "../services/knowledge-index.js";
import { consume } from "../services/entitlements.js";
import { askKnowledge } from "../services/knowledge.service.js";
import { ApiError } from "../utils/api-error.js";
import { sendSuccess } from "../utils/api-response.js";
import { ticketId } from "../validators/ticket.validator.js";

const status = z.enum(["draft", "published"]);
const content = z.strictObject({
  title: z.string().trim().min(1).max(140),
  body: z.string().trim().min(1).max(20000).refine(value => !value.includes("\0")),
  status,
  chatEnabled: z.boolean().default(false),
});
const version = z.number().int().positive();
const query = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  status: status.optional(), q: z.string().trim().max(140).default(""),
});
const manage = requireOrganizationPermission("knowledge:manage");
const missing = () => new ApiError(404, "ARTICLE_NOT_FOUND", "Article not found.");
const changed = () => new ApiError(409, "ARTICLE_CHANGED", "This article changed. Reload before editing.");

function view(doc: InstanceType<typeof Article>, full = false) {
  return {
    id: doc._id, chatEnabled: !!doc.chatEnabled, title: doc.title, status: doc.status, updatedAt: doc.updatedAt, revision: doc.revision,
    index: doc.status === "draft" ? "none" : doc.embeddingModel ? "semantic" : "local",
    ...(full && { body: doc.body }),
  };
}

export const knowledgeRouter = Router();
knowledgeRouter.use(requireOrganizationPermission("tickets:work"), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (organizationContext(req).organization.archivedAt) {
    throw new ApiError(409, "ORGANIZATION_ARCHIVED", "Restore this workspace first.");
  }
  if (["POST", "PUT", "DELETE"].includes(req.method) && !req.is("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send JSON.");
  }
  next();
});

knowledgeRouter.get("/", async (req, res) => {
  const { organization, role } = organizationContext(req);
  const { page, status, q } = query.parse(req.query);
  const pattern = q && new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const filter = {
    organizationId: organization._id,
    ...(role === "agent" ? { status: "published" as const } : status && { status }),
    ...(pattern && { $or: [{ title: pattern }, { body: pattern }] }),
  };
  const limit = 10;
  const [rows, total] = await Promise.all([
    Article.find(filter).select("-body -passages").sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    Article.countDocuments(filter),
  ]);
  sendSuccess(res, "Articles retrieved.", {
    articles: rows.map(row => view(row)), total, pages: Math.ceil(total / limit), provider: env.KNOWLEDGE_PROVIDER,
  });
});

knowledgeRouter.get("/:articleId", async (req, res) => {
  const { organization, role } = organizationContext(req);
  const item = await Article.findOne({ _id: ticketId.parse(req.params.articleId), organizationId: organization._id,
    ...(role === "agent" && { status: "published" as const }) }).select("-passages");
  if (!item) throw missing();
  sendSuccess(res, "Article retrieved.", { article: view(item, true) });
});

knowledgeRouter.post("/ask", async (req, res) => {
  const { question } = z.strictObject({ question: z.string().trim().min(2).max(800) }).parse(req.body);
  await consume(organizationContext(req).organization._id, "staff");
  const answer = await askKnowledge(organizationContext(req).organization._id, question);
  sendSuccess(res, "Knowledge search complete.", answer);
});

knowledgeRouter.post("/", manage, async (req, res) => {
  const { organization } = organizationContext(req);
  const data = content.parse(req.body);
  if (data.status === "draft") data.chatEnabled = false;
  const index = await indexArticle(data.title, data.body, data.status === "published");
  const item = await Article.create({ organizationId: organization._id, ...data, ...index });
  sendSuccess(res, "Article created.", { article: view(item, true) }, 201);
});

knowledgeRouter.put("/:articleId", manage, async (req, res) => {
  const filter = { _id: ticketId.parse(req.params.articleId), organizationId: organizationContext(req).organization._id };
  const { revision, ...data } = content.extend({ revision: version }).parse(req.body);
  if (data.status === "draft") data.chatEnabled = false;
  const current = await Article.findOne(filter).select("revision");
  if (!current) throw missing();
  if (current.revision !== revision) throw changed();
  const index = await indexArticle(data.title, data.body, data.status === "published");
  const item = await Article.findOneAndUpdate({ ...filter, revision },
    { $set: { ...data, ...index }, $inc: { revision: 1 } }, { returnDocument: "after" });
  if (!item) throw changed();
  sendSuccess(res, "Article updated.", { article: view(item, true) });
});

knowledgeRouter.delete("/:articleId", manage, async (req, res) => {
  const filter = { _id: ticketId.parse(req.params.articleId), organizationId: organizationContext(req).organization._id };
  const { revision } = z.strictObject({ revision: version }).parse(req.body);
  const removed = await Article.deleteOne({ ...filter, revision });
  if (!removed.deletedCount) {
    if (!await Article.exists(filter)) throw missing();
    throw changed();
  }
  sendSuccess(res, "Article deleted.");
});
