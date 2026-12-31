// This entry point is excluded from the production image. No external database or provider settings.
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { startTestMongo } from "../test/helpers/local-mongo.ts";

const host = "127.0.0.1";
const port = Number(process.env.DEMO_PORT || 4177);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid DEMO_PORT.");
const origin = "http://" + host + ":" + port;
let dispose, io, closing;
const workers = [];
async function stop() {
  closing ??= (async () => {
    await Promise.all(workers.map(stop => stop()));
    await io?.close();
    await dispose?.();
  })();
  return closing;
}

async function launch() {
  const html = await readFile(new URL("../../client/dist/index.html", import.meta.url), "utf8");
  await startTestMongo({ after(cleanup) { dispose = cleanup; } });
  // Configure before loading any application modules, including models with service imports.
  Object.assign(process.env, {
    SUPPORTIQ_SKIP_DOTENV: "1", NODE_ENV: "development", SERVE_CLIENT: "true",
    MONGODB_URI: "mongodb://127.0.0.1:" + mongoose.connection.port + "/supportiq_test",
    HOST: host, PORT: String(port), CLIENT_ORIGIN: origin, TRUST_PROXY_HOPS: "0",
    JWT_ACCESS_SECRET: randomBytes(32).toString("hex"), REFRESH_COOKIE_SAME_SITE: "strict",
    API_DOCS: "true", HTTP_LOGS: "false", BILLING_MODE: "demo", EMAIL_MODE: "preview",
    ATTACHMENT_STORAGE: "mongodb", KNOWLEDGE_PROVIDER: "local", REPLY_PROVIDER: "local",
    RATE_LIMIT_MAX: "500",
  });
  for (const key of ["REDIS_URL", "REPORT_CACHE_URL", "OPENAI_API_KEY", "RESEND_API_KEY"]) delete process.env[key];
  const { app } = await import("../src/app.ts");
  const { initializeModels } = await import("../src/models/initialize.ts");
  const { seed } = await import("./demo-data.mjs");
  const { attachRealtime } = await import("../src/realtime.ts");
  const { startWorkflowWorker } = await import("../src/workflow-worker.ts");
  const { startSlaWorker } = await import("../src/sla-worker.ts");
  const { startEmailWorker } = await import("../src/email-worker.ts");
  await initializeModels();
  const data = await seed();
  const demo = express();
  demo.disable("x-powered-by");
  demo.use((req, res, next) => {
    if (req.headers.host !== host + ":" + port) return res.sendStatus(403);
    next();
  });
  // Temporary login details stay in the isolated page and are never written to the Vite build.
  const entry = html.replace("</head>", '<meta name="supportiq-demo" content="' +
    encodeURIComponent(JSON.stringify(data)) + '"></head>');
  demo.get(["/", "/index.html"], helmet({ contentSecurityPolicy: { directives: {
    "connect-src": ["'self'", "ws://" + host + ":" + port], "upgrade-insecure-requests": null,
  } } }), (_req, res) => res.set("Cache-Control", "no-store").type("html").send(entry));
  demo.use(app);
  const server = createServer(demo);
  io = attachRealtime(server);
  server.listen(port, host);
  await once(server, "listening");
  workers.push(startWorkflowWorker(), startSlaWorker(), startEmailWorker());
  console.log("SupportIQ demo ready at " + origin + " / Temporary data only. Press Ctrl+C to stop.");
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("message", message => { if (message === "stop") void stop().finally(() => process.disconnect()); });
try { await launch(); }
catch (error) {
  console.error("Demo startup failed.", error.message);
  process.exitCode = 1;
  await stop();
  if (process.connected) process.disconnect();
}
