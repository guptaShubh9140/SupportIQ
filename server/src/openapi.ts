import { z } from "zod";
import { ruleInput, ruleUpdate, revisionInput, historyQuery } from "./validators/workflow.validator.js";
import { feedbackInput } from "./validators/feedback.validator.js";
import { userListQuerySchema, activityQuery, auditQuery, workspaceQuery, subscriptionsQuery, userChange, workspaceChange } from "./validators/admin.validator.js";
import { loginSchema, registrationSchema } from "./validators/auth.validator.js";
import { createOrganizationSchema, organizationListSchema, updateOrganizationSchema } from "./validators/organization.validator.js";
import { inviteSchema, acceptInvitationSchema, changeMemberRoleSchema } from "./validators/membership.validator.js";
import { staffTicket, newTicket, ticketPatch, ticketQuery } from "./validators/ticket.validator.js";
import { policySchema } from "./config/sla.js";
import { callback } from "./services/razorpay.js";
import { suggestionOptions } from "./services/reply-suggestion.service.js";
import { messageBody, pagination } from "./services/conversation.service.js";

type Options = {
  body?: z.ZodType; query?: z.ZodType; created?: boolean; file?: boolean; upload?: boolean;
  security?: Partial<Record<'bearer' | 'chatToken' | 'refresh' | 'webhook', string[]>>[]; description?: string; example?: object; response?: object;
};
type Method = "get" | "post" | "patch" | "put" | "delete";
const paths: Record<string, Record<string, object>> = {};
const json = (schema: object) => ({ "application/json": { schema } });
const text = { type: "string" };
const integer = { type: "integer" };
const id = { ...text, pattern: "^[0-9a-fA-F]{24}$" };
const object = (properties: object) => ({ type: "object", properties });
const success = (data: object = { type: "object" }) => ({
  ...object({ success: { const: true }, message: text, data }), required: ["success", "message"],
});
const schema = (type: z.ZodType) => {
  const { $schema, ...result } = z.toJSONSchema(type, { io: "input", unrepresentable: "any" });
  return result;
};
const anonymous = { security: [] };
const empty = z.strictObject({});
const fileUpload = { schema: { ...object({
  body: { ...text, maxLength: 5000 },
  attachments: { type: "array", minItems: 1, maxItems: 3, items: { ...text, format: "binary" },
    description: "Up to 5 MB each and 10 MB total." },
}), required: ["attachments"] } };

function operation(method: Method, path: string, tag: string, summary: string, opts: Options = {}) {
  const parameters: object[] = Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
    in: "path", name, required: true, schema: name === "audience" ? { ...text, enum: ["staff", "customer"] } : id,
  }));
  if (opts.query) {
    const query = schema(opts.query);
    for (const [name, value] of Object.entries(query.properties ?? {})) {
      parameters.push({ name, in: "query", required: query.required?.includes(name) ?? false, schema: value });
    }
  }
  if (path.endsWith("/webhook")) parameters.push({ name: "X-Razorpay-Event-Id", in: "header", required: true, schema: text });
  const requestBody = opts.body ? { required: true, content: {
    "application/json": { schema: schema(opts.body), example: opts.example },
    ...(opts.upload && { "multipart/form-data": fileUpload }),
  } } : undefined;
  const content = path.endsWith("/webhook") ? { "text/html": { schema: opts.response } } : opts.file ? { "*/*": { schema: { type: "string", format: "binary" } } } : json(opts.response ?? success());
  const errors = { $ref: "#/components/responses/ApiError" };
  const item = paths[path] ??= {};
  item[method] = {
    tags: [tag], summary, description: opts.description, parameters, requestBody,
    operationId: method + path.replace(/\W+/g, "_"), security: opts.security ?? [{ bearer: [] }],
    responses: {
      [opts.created ? 201 : 200]: { description: opts.created ? "Created" : "OK", content,
        headers: { "X-Request-Id": { schema: { ...text, format: "uuid" } } } },
      ...Object.fromEntries([400, 401, 403, 404, 409, 413, 415, 429, 500, 503].map(status =>
        [status, errors])),
      default: errors,
    },
  };
}

operation("get", "/api/health", "Health", "Check the HTTP service", anonymous);
operation("get", "/api/health/db", "Health", "Ping MongoDB", anonymous);
operation("get", "/readyz", "Health", "Check deployment readiness", { ...anonymous, response: object({ ready: { type: "boolean" } }) });
const ready = paths["/readyz"]!.get as { responses: Record<string, object> };
ready.responses[503] = { description: "Database unavailable", content: json(object({ ready: { const: false } })) };
operation("post", "/api/auth/register", "Authentication", "Register an account", {
  ...anonymous, body: registrationSchema, created: true, description: "Use 12 or more characters and at most 72 UTF-8 bytes.",
});
const session = success(object({ accessToken: text, tokenType: text, expiresIn: integer, user: { type: "object" } }));
operation("post", "/api/auth/login", "Authentication", "Start a session", { ...anonymous, body: loginSchema,
  response: session, description: "Returns an access token and sets an HttpOnly refresh cookie. Use the configured client origin." });
operation("get", "/api/auth/me", "Authentication", "Get my profile");
operation("post", "/api/auth/refresh", "Authentication", "Rotate the refresh cookie", { security: [{ refresh: [] }], response: session });
operation("post", "/api/auth/logout", "Authentication", "End the session", { security: [{ refresh: [] }] });
operation("get", "/api/admin/overview", "Platform admin", "Count platform users");
operation("get", "/api/admin/users", "Platform admin", "List users", { query: userListQuerySchema });
operation("get", "/api/admin/analytics", "Platform admin", "Review platform activity and billing by mode", { query: activityQuery });
operation("get", "/api/admin/workspaces", "Platform admin", "Find workspaces", { query: workspaceQuery });
operation("get", "/api/admin/subscriptions", "Platform admin", "Review subscriptions", { query: subscriptionsQuery });
operation("get", "/api/admin/audit", "Platform admin", "Review administrative changes", { query: auditQuery });
operation("patch", "/api/admin/users/{userId}/status", "Platform admin", "Suspend or reactivate an account", { body: userChange });
operation("patch", "/api/admin/workspaces/{organizationId}/status", "Platform admin", "Archive or restore a workspace", { body: workspaceChange });
operation("get", "/api/admin/metrics", "Platform admin", "Inspect HTTP latency, errors and report cache counters",
  { description: "Super admins only. Counters cover one running process and reset on restart." });

const base = "/api/organizations";
const org = base + "/{organizationId}";
const scoped = (prefix: string, tag: string) => (method: Method, suffix: string, title: string, opts?: Options) =>
  operation(method, prefix + suffix, tag, title, opts);
const workspace = scoped(base, "Workspaces");
workspace("get", "", "List my workspaces", { query: organizationListSchema });
workspace("post", "", "Create a workspace", { created: true, body: createOrganizationSchema,
  example: { name: "Example Support", slug: "example-support" } });
workspace("get", "/{organizationId}", "Read a workspace");
workspace("patch", "/{organizationId}", "Edit a workspace", { body: updateOrganizationSchema });
workspace("patch", "/{organizationId}/archive", "Archive a workspace");
workspace("patch", "/{organizationId}/restore", "Restore a workspace");
const team = scoped(org, "Team");
team("get", "/members", "List team members", { query: pagination });
team("patch", "/members/{memberId}", "Change a member's role", { body: changeMemberRoleSchema });
team("delete", "/members/{memberId}", "Remove a member");
team("get", "/invitations", "List invitations", { query: pagination });
team("post", "/invitations", "Invite a teammate", { created: true, body: inviteSchema });
team("delete", "/invitations/{invitationId}", "Revoke an invitation");
operation("post", base + "/invitations/accept", "Team", "Accept an invitation", { body: acceptInvitationSchema });

const ticketObject = object({ id, subject: text, description: text, requesterEmail: text, status: text, priority: text,
  assigneeId: { anyOf: [id, { type: "null" }] }, createdAt: { ...text, format: "date-time" }, updatedAt: { ...text, format: "date-time" } });
const oneTicket = success(object({ ticket: ticketObject }));
const workflows = scoped(org + "/workflows", "Workflow automation");
workflows("get", "", "List workflow rules in execution order");
workflows("post", "", "Create a workflow rule", { body: ruleInput, created: true,
  description: "Owner or admin. The first matching enabled rule runs. Provide at least one action and use null for unused options." });
workflows("put", "/{ruleId}", "Replace a rule or toggle its enabled flag", { body: ruleUpdate });
workflows("delete", "/{ruleId}", "Delete a rule at its current revision", { body: revisionInput });
workflows("get", "/history", "List executions and follow-ups", { query: historyQuery });
const staff = scoped(org + "/tickets", "Staff tickets");
staff("get", "", "Search and filter tickets", { query: ticketQuery, response: success(object({
  tickets: { type: "array", items: ticketObject }, pagination: object({ page: integer, total: integer, limit: integer, totalPages: integer }),
})) });
staff("post", "", "Create a support ticket", { body: staffTicket, created: true, response: oneTicket,
  example: { subject: "Invoice request", description: "Please send the receipt.", requesterEmail: "visitor@example.org" } });
staff("get", "/counts", "Count active tickets by queue");
staff("get", "/customers", "List customers", { query: pagination });
staff("get", "/{ticketId}", "Read a ticket", { response: oneTicket });
staff("patch", "/{ticketId}", "Update a ticket", { body: ticketPatch, response: oneTicket });
staff("post", "/{ticketId}/classify", "Refresh AI classification", { body: empty });
staff("post", "/{ticketId}/suggest-reply", "Draft a reply for review", { body: suggestionOptions });
const message = { body: messageBody, upload: true, created: true };
staff("post", "/{ticketId}/notes", "Add a private staff note", message);
const customer = scoped("/api/customer/organizations/{organizationId}/tickets", "Customer portal");
customer("post", "", "Open a ticket for myself", { body: newTicket.pick({ subject: true, description: true }), created: true });
customer("get", "", "List my requests", { query: pagination });
customer("get", "/{ticketId}", "Read my request", { description: "Includes canRate and any feedback already submitted by the requester." });
customer("post", "/{ticketId}/feedback", "Rate a resolved or closed request", {
  body: feedbackInput, created: true, description: "One rating per ticket, from the authenticated requester. Self-resolutions and duplicate ratings return 409.",
  response: success(object({ feedback: object({ rating: integer, comment: text, submittedAt: text }) })),
});
for (const tickets of [staff, customer]) {
  tickets("get", "/{ticketId}/messages", "Read the conversation", { query: pagination });
  tickets("post", "/{ticketId}/messages", "Send a reply", message);
  tickets("get", "/{ticketId}/messages/{messageId}/attachments/{attachmentId}", "Download an attachment", { file: true });
}

const analytics = scoped(org + "/analytics", "Analytics");
const dates = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });
const range = { query: dates, description: "Owners and admins. Supply both UTC dates for 1 to 366 days or omit both for the last 30 days." };
analytics("get", "/feedback", "Review CSAT, resolver scores and recent feedback", {
  query: dates.extend({ page: z.coerce.number().int().min(1).max(10000).optional() }),
  description: range.description + " Filters by feedback date. CSAT is the percentage of ratings of 4 or 5. Comments are paginated in groups of ten.",
});
analytics("get", "/overview", "Summarize workload and outcomes", range);
analytics("get", "/trends", "Compare daily ticket counts", range);
analytics("get", "/agents", "Compare agent performance", range);
analytics("get", "/tickets", "List a report segment", { query: dates.extend({
  group: z.enum(["urgentUnassigned", "negativeActive", "review", "priority", "category", "sentiment"]),
  value: z.string().optional(), page: z.string().optional(),
}), description: "Supply value for category, sentiment or priority." });
const sla = scoped(org + "/sla", "Service levels");
sla("get", "", "Read service targets");
sla("put", "", "Set reply and resolution targets in minutes", { body: policySchema });
const knowledge = scoped(org + "/knowledge", "Knowledge base");
const article = z.strictObject({ title: z.string().min(1).max(140), body: z.string().min(1).max(20000),
  status: z.enum(["draft", "published"]), chatEnabled: z.boolean().default(false) });
const revision = z.object({ revision: z.int().positive() });
knowledge("get", "", "Search articles", { query: z.object({ page: z.string().optional(), q: z.string().optional(), status: article.shape.status.optional() }) });
knowledge("post", "", "Create an article", { body: article, created: true });
knowledge("get", "/{articleId}", "Read an article");
knowledge("put", "/{articleId}", "Update an article", { body: article.extend(revision.shape) });
knowledge("delete", "/{articleId}", "Delete an article", { body: revision });
knowledge("post", "/ask", "Ask a knowledge base question", { body: z.object({ question: z.string().min(2).max(800) }) });
const chat = scoped("/api/chat/{organizationId}", "Support chat");
const optionalAuth = { security: [{}, { bearer: [] }] };
const chatAuth = { security: [{ chatToken: [] }, { bearer: [], chatToken: [] }] };
chat("get", "", "Read the public greeting", optionalAuth);
chat("post", "/sessions", "Start a guest or linked chat", { ...optionalAuth, body: empty, created: true });
chat("get", "/messages", "Resume a chat", chatAuth);
chat("post", "/messages", "Ask a question or request a person", { ...chatAuth,
  body: z.object({ requestId: z.uuid(), question: z.string().min(1).max(800), human: z.boolean().default(false) }) });
chat("get", "/messages/{messageId}/attachments/{fileId}", "Download a chat attachment", { ...chatAuth, file: true });
operation("get", org + "/chat", "Support chat", "Read widget settings");
operation("put", org + "/chat", "Support chat", "Configure the widget", { body: z.object({ enabled: z.boolean(), greeting: z.string().min(1).max(180) }) });
const inbox = scoped("/api/notifications/{organizationId}/{audience}", "Notifications");
inbox("get", "", "List inbox notifications", { query: pagination });
inbox("get", "/unread-count", "Count unread items");
inbox("patch", "/read-all", "Mark all as read");
inbox("patch", "/{notificationId}/read", "Mark one as read");
inbox("get", "/email", "Read email settings");
inbox("post", "/email/code", "Request email verification", { body: empty });
inbox("patch", "/email", "Update email preferences", { body: z.object({ enabled: z.boolean(), code: z.string().regex(/^\d{6}$/).optional() }) });
const billing = scoped(org + "/billing", "Workspace billing");
billing("get", "", "View subscriptions, payments and usage");
billing("post", "/checkout", "Start or resume checkout", { body: z.object({ plan: z.enum(["pro", "enterprise"]) }) });
billing("post", "/verify", "Verify a Razorpay payment", { body: callback });
billing("post", "/refresh", "Refresh subscription status", { body: empty });
billing("post", "/cancel", "Cancel a subscription or checkout", { body: z.object({ id: z.string(), status: z.string() }) });
operation("post", "/api/billing/razorpay/webhook", "Workspace billing", "Receive a signed Razorpay event", {
  security: [{ webhook: [] }], description: "Sign the original JSON bytes with the webhook secret. Preserve the provider event ID.",
  body: z.object({ event: z.string(), payload: z.object({}).loose() }).loose(), response: { type: "string", example: "OK" },
});

const error = { description: "Request rejected. Inspect code and X-Request-Id.", content: json({ $ref: "#/components/schemas/Error" }) };
export const spec = {
  openapi: "3.1.0",
  info: { title: "SupportIQ API", version: "1.0.0", description: "Use a Bearer access token. Workspace roles are checked on every protected operation. Dates are UTC. Requests have an X-Request-Id response header." },
  paths,
  components: {
    securitySchemes: {
      bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      refresh: { type: "apiKey", in: "cookie", name: "supportiq_refresh" },
      chatToken: { type: "apiKey", in: "header", name: "X-Chat-Token" },
      webhook: { type: "apiKey", in: "header", name: "X-Razorpay-Signature" },
    },
    responses: { ApiError: error },
    schemas: { Error: object({ success: { const: false }, message: text, code: text, details: { type: "array", items: { type: "object" } } }) },
  },
};
