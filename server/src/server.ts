import { initializeModels } from "./models/initialize.js";
import { startWorkflowWorker } from "./workflow-worker.js";
import { stopReportCache } from "./services/report-cache.js";
import { startEmailWorker } from "./email-worker.js";
import { startSlaWorker } from "./sla-worker.js";
import { createServer } from "node:http";
import { attachRealtime } from "./realtime.js";
import { once } from "node:events";
import { app } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";

const server = createServer(app);
const io = attachRealtime(server);
let stopping = false;
let stopWorkflows: (() => Promise<void>) | undefined;
let stopEmailWorker: (() => Promise<void>) | undefined;
let stopWorker: (() => Promise<void>) | undefined;

async function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  try {
    await Promise.all([stopWorker?.(), stopEmailWorker?.(), stopWorkflows?.()]);
    await io.close();
    stopReportCache();
    await disconnectDatabase();
    console.log("SupportIQ stopped. MongoDB disconnected.");
  } catch {
    console.error("Shutdown failed.");
    process.exitCode = 1;
  }
}

let startupError = "MongoDB unavailable. Check MONGODB_URI and ensure MongoDB is running.";
try {
  await connectDatabase();
  console.log("MongoDB connected.");
  await initializeModels(message => { startupError = message; });
  startupError = "Could not start the HTTP server. Check HOST and PORT.";
  server.listen(env.PORT, env.HOST);
  await once(server, "listening");
  startupError = "Could not initialize the SLA worker.";
  stopWorker = startSlaWorker();
  stopEmailWorker = startEmailWorker();
  stopWorkflows = startWorkflowWorker();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  console.log(`SupportIQ listening at http://${env.HOST}:${env.PORT}`);
} catch {
  // Driver errors can contain sensitive connection details.
  console.error(startupError);
  process.exitCode = 1;
  await shutdown();
}
