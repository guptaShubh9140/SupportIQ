import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

// Tests and the production smoke check supply isolated settings.
if (process.env.NODE_ENV !== "test" && process.env.SUPPORTIQ_SKIP_DOTENV !== "1") {
  dotenv.config({
    path: fileURLToPath(new URL("../../.env", import.meta.url)),
    quiet: true,
  });
}

const positiveInt = z.coerce.number().int().positive();
const redisUrl = z.string().trim().refine(value => {
  const url = URL.parse(value);
  return !!url?.hostname && ["redis:", "rediss:"].includes(url.protocol);
}, "Expected a Redis connection URL").optional();
const schema = z.object({
  MONGODB_URI: z.string().trim().regex(
    /^mongodb(?:\+srv)?:\/\/[^\s/?]+\/[^\s/?]+(?:\?\S*)?$/,
    "Use a MongoDB connection string with a database name",
  ).optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_DOCS: z.enum(["true", "false"]).optional(),
  HTTP_LOGS: z.enum(["true", "false"]).optional(),
  SERVE_CLIENT: z.enum(["true", "false"]).default("false").transform(value => value === "true"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  HOST: z.union([z.ipv4(), z.literal("localhost")]).default("127.0.0.1"),
  PORT: positiveInt.max(65535).default(5000),
  CLIENT_ORIGIN: z.string().refine((value) => {
    const url = URL.parse(value);
    return url && ["http:", "https:"].includes(url.protocol) && url.origin === value;
  }, "Expected an HTTP(S) origin without a path or trailing slash").default("http://localhost:5173"),
  RATE_LIMIT_WINDOW_MS: positiveInt.max(2_147_483_647).default(60000),
  RATE_LIMIT_MAX: positiveInt.default(100),
  REDIS_URL: redisUrl,
  REPORT_CACHE_URL: redisUrl,
  SLA_SCAN_MS: positiveInt.min(1000).max(3600000).default(30000),
  SLA_QUEUE: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).default("supportiq-sla"),
  BODY_LIMIT_KB: positiveInt.default(100),
  BILLING_MODE: z.enum(["demo", "test", "live", "off"]).optional(),
  RAZORPAY_KEY_ID: z.string().trim().optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional(),
  RAZORPAY_PRO_PLAN_ID: z.string().trim().optional(),
  RAZORPAY_ENTERPRISE_PLAN_ID: z.string().trim().optional(),
  EMAIL_MODE: z.enum(["preview", "resend", "off"]).default("preview"),
  EMAIL_FROM: z.string().trim().optional(),
  RESEND_API_KEY: z.string().trim().optional(),
  ATTACHMENT_STORAGE: z.enum(["mongodb", "cloudinary"]).default("mongodb"),
  CLOUDINARY_CLOUD_NAME: z.string().trim().regex(/^[a-zA-Z0-9_-]*$/).optional(),
  CLOUDINARY_API_KEY: z.string().trim().optional(),
  CLOUDINARY_API_SECRET: z.string().trim().optional(),
  KNOWLEDGE_PROVIDER: z.enum(["local", "openai"]).default("local"),
  REPLY_PROVIDER: z.enum(["local", "openai"]).default("local"),
  OPENAI_API_KEY: z.string().trim().optional(),
  OPENAI_REPLY_MODEL: z.string().trim().min(1).max(100).default("gpt-5.4-mini"),
  JWT_ACCESS_SECRET: z.string().regex(/^[0-9a-fA-F]{64}$/, "Use 32 random bytes encoded as 64 hexadecimal characters"),
  ACCESS_TOKEN_TTL_SECONDS: positiveInt.max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: positiveInt.max(30).default(7),
  REFRESH_COOKIE_SAME_SITE: z.enum(["lax", "strict", "none"]).default("lax"),
}).transform((values, ctx) => {
  if (values.BILLING_MODE === "test" || values.BILLING_MODE === "live") {
    const issue = (key: string) => ctx.addIssue({ code: "custom", path: [key], message: "Check Razorpay settings for the selected mode" });
    if (!new RegExp("^rzp_" + values.BILLING_MODE + "_[a-zA-Z0-9]+$").test(values.RAZORPAY_KEY_ID ?? "")) issue("RAZORPAY_KEY_ID");
    if (!values.RAZORPAY_KEY_SECRET) issue("RAZORPAY_KEY_SECRET");
    if (!values.RAZORPAY_WEBHOOK_SECRET || values.RAZORPAY_WEBHOOK_SECRET === values.RAZORPAY_KEY_SECRET) issue("RAZORPAY_WEBHOOK_SECRET");
    for (const key of ["RAZORPAY_PRO_PLAN_ID", "RAZORPAY_ENTERPRISE_PLAN_ID"] as const) {
      if (!/^plan_[a-zA-Z0-9]+$/.test(values[key] ?? "")) issue(key);
    }
    if (values.RAZORPAY_PRO_PLAN_ID === values.RAZORPAY_ENTERPRISE_PLAN_ID) issue("RAZORPAY_ENTERPRISE_PLAN_ID");
  }
  if (values.EMAIL_MODE === "resend") {
    if (!values.RESEND_API_KEY) ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "Required for Resend" });
    if (!z.email().safeParse(values.EMAIL_FROM).success) {
      ctx.addIssue({ code: "custom", path: ["EMAIL_FROM"], message: "Use the sender email address" });
    }
  }
  if (values.ATTACHMENT_STORAGE === "cloudinary") {
    for (const key of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"] as const) {
      if (!values[key]) ctx.addIssue({ code: "custom", path: [key], message: "Required for Cloudinary attachments" });
    }
  }
  if (values.KNOWLEDGE_PROVIDER === "openai" && !values.OPENAI_API_KEY) {
    ctx.addIssue({ code: "custom", path: ["OPENAI_API_KEY"], message: "Required for OpenAI knowledge search" });
  }
  if (values.REPLY_PROVIDER === "openai" && !values.OPENAI_API_KEY) {
    ctx.addIssue({ code: "custom", path: ["OPENAI_API_KEY"], message: "Required for OpenAI reply suggestions" });
    return z.NEVER;
  }
  if (!values.MONGODB_URI && values.NODE_ENV === "production") {
    ctx.addIssue({ code: "custom", path: ["MONGODB_URI"], message: "Required in production" });
    return z.NEVER;
  }
  if (values.REFRESH_COOKIE_SAME_SITE === "none" && values.NODE_ENV !== "production") {
    ctx.addIssue({ code: "custom", path: ["REFRESH_COOKIE_SAME_SITE"], message: "None requires a Secure production cookie" });
    return z.NEVER;
  }
  const BILLING_MODE = values.BILLING_MODE ?? (values.NODE_ENV === "production" ? "off" : "demo");
  const enabled = (flag: string | undefined, fallback: boolean) => flag === undefined ? fallback : flag === "true";
  return { ...values, BILLING_MODE,
    API_DOCS: enabled(values.API_DOCS, values.NODE_ENV !== "production"),
    HTTP_LOGS: enabled(values.HTTP_LOGS, values.NODE_ENV !== "test"),
    MONGODB_URI: values.MONGODB_URI ?? "mongodb://127.0.0.1:27017/supportiq" };
});

export function parseEnv(values: NodeJS.ProcessEnv) {
  const clientOrigin = values.CLIENT_ORIGIN ?? (values.NODE_ENV === "production" ? values.RENDER_EXTERNAL_URL : undefined);
  if (values.NODE_ENV === "production" && values.SERVE_CLIENT === "true" && !clientOrigin) {
    throw new Error("Set CLIENT_ORIGIN or RENDER_EXTERNAL_URL to the public application origin.");
  }
  const result = schema.safeParse({ ...values, CLIENT_ORIGIN: clientOrigin });
  if (!result.success) {
    const errors = result.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${errors.join("\n")}`);
  }
  if (result.data.NODE_ENV === "production") {
    const origin = new URL(result.data.CLIENT_ORIGIN);
    if (origin.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
      throw new Error("CLIENT_ORIGIN must use HTTPS in production except on localhost.");
    }
  }
  return result.data;
}

export const env = parseEnv(process.env);
