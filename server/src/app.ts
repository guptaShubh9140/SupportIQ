import { fileURLToPath } from "node:url";
import { observe, validateInput } from "./middlewares/http.middleware.js";
import { serveFrontend } from "./frontend.js";
import { razorpayWebhook } from "./routes/billing.routes.js";
import { chatRouter } from "./routes/chat.routes.js";
import { notificationRouter } from "./routes/notification.routes.js";
import { customerTickets } from "./routes/conversation.routes.js";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";

import { env } from "./config/env.js";
import { databaseReady } from "./config/database.js";
import { errorHandler, notFound } from "./middlewares/error.middleware.js";
import { ApiError } from "./utils/api-error.js";
import { sendSuccess } from "./utils/api-response.js";
import { authRouter } from "./routes/auth.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { organizationRouter } from "./routes/organization.routes.js";

export const app = express();
app.set("env", env.NODE_ENV);
if (env.TRUST_PROXY_HOPS) app.set("trust proxy", env.TRUST_PROXY_HOPS);
const limit = env.BODY_LIMIT_KB * 1024;

app.disable("x-powered-by");
app.use(observe);
app.use(helmet());
// Probe traffic must not consume the API rate limit or be throttled by users.
// The two static pages only need the readiness bit, never session credentials.
const probeOrigins = [env.CLIENT_ORIGIN];
if (env.CLIENT_ORIGIN === "https://supportiq-ixhp.onrender.com") {
  probeOrigins.push("https://supportiq-preview.onrender.com", "https://supportiq-live-desk.onrender.com");
}
app.get("/readyz", cors({ origin: probeOrigins }), async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const ready = await databaseReady();
  res.status(ready ? 200 : 503).json({ ready });
});
app.use(cors({ origin: [env.CLIENT_ORIGIN], credentials: true, exposedHeaders: ["X-Request-Id"] }));
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_MAX,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMIT_EXCEEDED", "Too many requests. Please try again later."));
  },
}));
// Verify the exact webhook bytes before the global JSON parser.
app.post("/api/billing/razorpay/webhook", express.raw({ type: "application/json", limit: "256kb", inflate: false }), razorpayWebhook);
app.use(express.json({ limit, inflate: false }));
app.use("/api", validateInput);
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "SupportIQ server is running");
});

app.get("/api/health/db", async (_req, res) => {
  const ready = await databaseReady();
  if (!ready) {
    throw new ApiError(503, "DATABASE_UNAVAILABLE", "The database is temporarily unavailable.");
  }
  res.set("Cache-Control", "no-store");
  sendSuccess(res, "MongoDB is connected", { database: "connected" });
});

if (env.API_DOCS) {
  const root = fileURLToPath(new URL("../docs/", import.meta.url));
  app.get("/api/openapi.json", async (_req, res) => res.json((await import("./openapi.js")).spec));
  for (const file of ["index.html", "explorer.css", "explorer.js"]) {
    app.get(file === "index.html" ? "/api/docs" : "/api/docs/" + file, (_req, res) => {
      res.sendFile(file, { root });
    });
  }
}

// Routes must be registered before these final middleware functions.
app.use("/api/chat/:organizationId", chatRouter);
app.use("/api/auth", authRouter);
app.use("/api/admin", adminRouter);
app.use("/api/organizations", organizationRouter);
app.use("/api/customer/organizations/:organizationId/tickets", customerTickets);
app.use("/api/notifications/:organizationId/:audience", notificationRouter);
if (env.SERVE_CLIENT) serveFrontend(app);
app.use(notFound);
app.use(errorHandler);
